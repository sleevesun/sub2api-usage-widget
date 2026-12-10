use flate2::read::GzDecoder;
use std::{io::Read, time::Duration};

const LIMIT: usize = 3 * 1024 * 1024;

fn source(path: &str) -> Option<String> {
    let metrics = path
        .strip_prefix("/assets/model-iq-metrics-")
        .and_then(|p| p.strip_suffix(".json"));
    if path == "/model-iq-data.json"
        || path == "/assets/model-iq.js"
        || metrics.is_some_and(|hash| {
            (8..=64).contains(&hash.len()) && hash.bytes().all(|b| b.is_ascii_hexdigit())
        })
    {
        return Some(format!("https://geminiradar.com{path}"));
    }
    let is_daily = path.strip_prefix("/api/v1/dailies/").is_some_and(|date| {
        date == "latest"
            || (date.len() == 10 && chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d").is_ok())
    });
    let is_board = [
        "",
        "/category/coding",
        "/category/reasoning",
        "/category/professional",
        "/category/knowledge",
    ]
    .iter()
    .any(|category| {
        [".md", "/prices.md"]
            .iter()
            .any(|suffix| path == format!("/leaderboard{category}{suffix}"))
    });
    (is_daily || is_board || path == "/free-tokens.md").then(|| format!("https://aihot.news{path}"))
}

#[derive(serde::Serialize)]
pub struct FeedResponse {
    body: Option<String>,
    etag: Option<String>,
}

#[tauri::command]
pub async fn read_public_feed(path: String, etag: Option<String>) -> Result<FeedResponse, String> {
    use reqwest::header::*;
    let url = source(&path).ok_or("未知数据来源")?;
    static CLIENT: std::sync::LazyLock<Result<reqwest::Client, reqwest::Error>> = std::sync::LazyLock::new(|| {
        reqwest::Client::builder().timeout(Duration::from_secs(20))
            .redirect(reqwest::redirect::Policy::none()).build()
    });
    let client = CLIENT.as_ref().map_err(|_| "无法初始化连接")?;
    let mut request = client
        .get(url)
        .header(ACCEPT_ENCODING, "gzip")
        .header(USER_AGENT, "Sub2API-Usage/0.4.5");
    if let Some(tag) = etag {
        request = request.header(IF_NONE_MATCH, tag);
    }
    let mut response = request
        .send()
        .await
        .map_err(|_| "无法连接数据源，请检查网络后重试")?;
    let status = response.status();
    let etag = response
        .headers()
        .get(ETAG)
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);
    if status.as_u16() == 304 {
        return Ok(FeedResponse { body: None, etag });
    }
    if !status.is_success() {
        return Err(format!("数据源返回 HTTP {}", status.as_u16()));
    }
    let gzip = response
        .headers()
        .get(CONTENT_ENCODING)
        .is_some_and(|v| v == "gzip");
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "内容读取失败")? {
        if bytes.len() + chunk.len() > LIMIT {
            return Err("响应超过大小限制".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    if gzip {
        let mut decoded = Vec::new();
        GzDecoder::new(&bytes[..])
            .take((LIMIT + 1) as u64)
            .read_to_end(&mut decoded)
            .map_err(|_| "响应解压失败")?;
        if decoded.len() > LIMIT {
            return Err("内容超过大小限制".into());
        }
        bytes = decoded;
    }
    let body = String::from_utf8(bytes).map_err(|_| "数据源编码异常")?;
    Ok(FeedResponse {
        body: Some(body),
        etag,
    })
}

#[tauri::command]
pub fn open_feed_link(url: String) -> Result<(), String> {
    let address = reqwest::Url::parse(&url).map_err(|_| "链接无效")?;
    if address.scheme() != "https"
        || address.host_str().is_none()
        || !address.username().is_empty()
        || address.password().is_some()
    {
        return Err("只支持 HTTPS 网页".into());
    }
    super::codex_radar::open_browser(address.as_str())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn limits_public_sources() {
        assert!(source("/leaderboard/category/coding/prices.md").is_some());
        assert!(source("/api/v1/dailies/2026-12-04").is_some());
        for path in [
            "https://example.test",
            "/api/v1/dailies/2026-02-30",
            "/leaderboard/../auth",
            "//elsewhere",
        ] {
            assert!(source(path).is_none());
        }
    }
    #[test]
    #[ignore = "uses public network sources"]
    fn live_gzip_feed_sources() {
        tauri::async_runtime::block_on(async {
            for (path, marker) in [
                ("/leaderboard/category/coding/prices.md", "AIHOT"),
                ("/api/v1/dailies/latest", "sections"),
                ("/free-tokens.md", "提供方"),
                ("/model-iq-data.json", "variants"),
            ] {
                let response = read_public_feed(path.to_owned(), None).await.unwrap();
                assert!(response.body.unwrap().contains(marker), "{path}");
            }
        });
    }
}

