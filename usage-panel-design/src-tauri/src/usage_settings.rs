use super::*;
use serde::Deserialize;
use sha2::{Digest, Sha256};

#[derive(Default, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Preferences {
    pub base_url: Option<String>,
    pub binding: Option<String>,
    pub minutes: Option<u64>,
    pub notifications: bool,
    pub display_name: String,
}

fn preferences_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(custom_base_url_path(app)?.with_file_name("usage-preferences.json"))
}

pub(super) fn preferences(app: &AppHandle) -> Result<Preferences, String> {
    match fs::read(preferences_path(app)?) {
        Ok(bytes) => {
            serde_json::from_slice(&bytes).map_err(|_| "无法解析用量设置，请检查配置文件".into())
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Preferences {
            base_url: read_custom_base_url(app)?,
            ..Default::default()
        }),
        Err(_) => Err("无法读取用量设置".into()),
    }
}

pub(super) fn source_id(credentials: &Credentials) -> String {
    let mut digest = Sha256::new();
    digest.update(credentials.base_url.as_bytes());
    digest.update([0]);
    digest.update(credentials.api_key.as_bytes());
    format!("{:x}", digest.finalize())
}

fn requires_lan_consent(creds: &Credentials) -> bool {
    reqwest::Url::parse(&creds.base_url).is_ok_and(|url| is_lan_http(&url))
}

fn required_binding(pref: &Preferences, custom: bool, creds: &Credentials) -> Option<String> {
    if requires_lan_consent(creds) {
        // Never treat a legacy address/key match as consent to plaintext transport.
        Some(format!("lan-http:{}", source_id(creds)))
    } else if custom || pref.base_url.is_some() {
        Some(source_id(creds))
    } else {
        None
    }
}

pub(super) fn needs_binding(pref: &Preferences, custom: bool, creds: &Credentials) -> bool {
    required_binding(pref, custom, creds).is_some_and(|id| pref.binding.as_ref() != Some(&id))
}

fn check_transport_consent(creds: &Credentials, allow_lan_http: bool) -> Result<(), String> {
    if requires_lan_consent(creds) && !allow_lan_http {
        return Err("请在设置中确认允许通过内网 HTTP 明文传输 API Key。".into());
    }
    Ok(())
}

pub(super) fn read_credentials(app: &AppHandle) -> Result<Credentials, String> {
    let pref = preferences(app)?;
    let base_url = match &pref.base_url {
        Some(url) => validate_base_url(url.clone())?,
        None => read_provider_config()?.base_url,
    };
    let custom = read_custom_api_key()?;
    let has_custom = custom.is_some();
    let api_key = match custom {
        Some(key) => key,
        None => read_codex_api_key()?,
    };
    let creds = Credentials { base_url, api_key };
    if needs_binding(&pref, has_custom, &creds) {
        check_transport_consent(&creds, false)?;
        return Err("请在设置中核对服务地址并确认使用当前 Key".into());
    }
    Ok(creds)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Draft {
    base_url: Option<String>,
    expected_url: Option<String>,
    api_key: Option<String>,
    restore: bool,
    confirmed: bool,
    #[serde(default)]
    allow_lan_http: bool,
    minutes: u64,
    notifications: bool,
    display_name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Saved {
    source: SourceInfo,
    snapshot: Option<UsageEnvelope>,
}

// Stage non-secret settings before touching the credential store. Failed promotion
// compensates for a completed credential change, never leaving a new URL active.
fn commit(
    path: &std::path::Path,
    pref: &Preferences,
    change: impl FnOnce() -> Result<(), String>,
    rollback: impl FnOnce() -> Result<(), String>,
) -> Result<(), String> {
    let stage = path.with_extension(format!("{}.tmp", std::process::id()));
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|_| "无法创建设置目录")?;
    }
    fs::write(
        &stage,
        serde_json::to_vec(pref).map_err(|_| "无法编码设置")?,
    )
    .map_err(|_| "无法写入设置，请检查磁盘和权限")?;
    let result = change().and_then(|_| {
        if fs::rename(&stage, path).is_ok() {
            return Ok(());
        }
        rollback().map_err(|_| "保存失败，凭据恢复失败，请重新配置 Key")?;
        Err("保存失败，已保留原设置".into())
    });
    if result.is_err() {
        let _ = fs::remove_file(stage);
    }
    result
}

#[tauri::command]
pub(super) async fn save_usage_settings(app: AppHandle, draft: Draft) -> Result<Saved, String> {
    let state = app.state::<UsageState>();
    let _guard = state.gate.lock().await;
    if ![5, 10, 30].contains(&draft.minutes) || draft.display_name.chars().count() > 64 {
        return Err("请检查刷新间隔和显示名称".into());
    }
    let old = preferences(&app)?;
    let mut info = source_info_value(&app, &state)?;
    let previous = read_custom_api_key()?;
    let base_url = normalize_optional_base_url(draft.base_url)?;
    let provider = read_provider_config().ok().map(|p| p.base_url);
    let target = effective_base_url(base_url.clone(), provider.clone());
    if target != normalize_optional_base_url(draft.expected_url)? {
        return Err("目标地址已变化，请重新打开设置核对".into());
    }
    let new_key = draft.api_key.map(validate_api_key).transpose()?;
    if draft.restore && (new_key.is_some() || base_url.is_some()) {
        return Err("恢复 Codex 时请使用默认地址和凭据".into());
    }
    let custom = if draft.restore {
        None
    } else {
        new_key.clone().or_else(|| previous.clone())
    };
    let key = match custom.clone() {
        Some(key) => Some(key),
        None => read_codex_api_key().ok(),
    };
    let mut pref = Preferences {
        base_url,
        minutes: Some(draft.minutes),
        notifications: draft.notifications,
        display_name: draft.display_name.trim().to_owned(),
        binding: old.binding.clone(),
    };
    let changed = new_key.is_some()
        || draft.restore
        || old.base_url != pref.base_url
        || info.needs_confirmation;
    let snapshot = if changed {
        let creds = Credentials {
            base_url: target.clone().ok_or("未配置服务地址")?,
            api_key: key.ok_or("请先输入可用的 API Key")?,
        };
        check_transport_consent(&creds, draft.allow_lan_http)?;
        if new_key.is_none() && !draft.restore && !draft.confirmed {
            return Err("请核对目标地址并确认使用当前 Key".into());
        }
        let result = request_usage_with_credentials(creds.clone()).await?;
        if pref.base_url.is_none() && read_provider_config()?.base_url != creds.base_url {
            return Err("验证期间 Codex 地址发生变化，请重试".into());
        }
        if custom.is_none() && read_codex_api_key()? != creds.api_key {
            return Err("验证期间 Codex Key 发生变化，请重试".into());
        }
        pref.binding = required_binding(&pref, custom.is_some(), &creds);
        Some(result)
    } else {
        None
    };
    let update_key = |value: &Option<String>| match value {
        Some(key) => save_custom_api_key(key),
        None => delete_custom_api_key(),
    };
    let different = previous != custom;
    commit(
        &preferences_path(&app)?,
        &pref,
        || {
            if different {
                update_key(&custom)
            } else {
                Ok(())
            }
        },
        || {
            if different {
                update_key(&previous)
            } else {
                Ok(())
            }
        },
    )?;
    set_schedule(&state, draft.minutes);
    let _ = app.emit("interval-changed", draft.minutes);
    set_notifications(&state, draft.notifications);
    info.base_url = target;
    info.provider_url = provider;
    info.custom_base_url_configured = pref.base_url.is_some();
    info.custom_key_configured = custom.is_some();
    info.key_configured = info.custom_key_configured || info.codex_key_configured;
    info.key_source = if info.custom_key_configured {
        "secureStore"
    } else if info.codex_key_configured {
        "codexAuth"
    } else {
        "none"
    }
    .into();
    info.needs_confirmation = false;
    info.refresh_minutes = draft.minutes;
    info.notifications_enabled = draft.notifications;
    info.display_name = Some(pref.display_name);
    let snapshot = snapshot.map(|mut value| {
        value.revision = state.revision.fetch_add(1, Ordering::SeqCst) + 1;
        store_snapshot(&app, value)
    });
    Ok(Saved {
        source: info,
        snapshot,
    })
}

pub(super) fn set_schedule(state: &UsageState, minutes: u64) {
    state.refresh_minutes.store(minutes, Ordering::Relaxed);
    state.reschedule.notify_one();
}

pub(super) fn set_notifications(state: &UsageState, enabled: bool) {
    state
        .notifications_enabled
        .store(enabled, Ordering::Relaxed);
    if !enabled {
        state.low_balance_notified.store(false, Ordering::Relaxed);
    }
}

pub(super) async fn wait_for_refresh(state: &UsageState) {
    loop {
        let minutes = state.refresh_minutes.load(Ordering::Relaxed).max(1);
        if tokio::time::timeout(
            Duration::from_secs(minutes * 60),
            state.reschedule.notified(),
        )
        .await
        .is_err()
        {
            return;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn changing_the_interval_wakes_an_active_timer() {
        let state = UsageState::default();
        tokio::runtime::Builder::new_current_thread()
            .enable_time()
            .build()
            .unwrap()
            .block_on(async {
                for minutes in [30, 5, 30] {
                    let wake = state.reschedule.notified();
                    set_schedule(&state, minutes);
                    tokio::time::timeout(Duration::from_millis(100), wake)
                        .await
                        .unwrap();
                    assert_eq!(state.refresh_minutes.load(Ordering::Relaxed), minutes);
                }
            });
    }

    #[test]
    fn lan_http_consent_is_scoped_to_the_exact_address_and_key() {
        for custom in [false, true] {
            let mut creds = Credentials {
                base_url: "http://10.1.2.3:9019".into(),
                api_key: "fixture".into(),
            };
            let mut pref = Preferences {
                base_url: custom.then(|| creds.base_url.clone()),
                binding: Some(source_id(&creds)),
                ..Default::default()
            };
            assert!(needs_binding(&pref, custom, &creds));
            assert!(check_transport_consent(&creds, false).is_err());
            assert!(check_transport_consent(&creds, true).is_ok());
            pref.binding = required_binding(&pref, custom, &creds);
            assert!(!needs_binding(&pref, custom, &creds));
            creds.base_url.push_str("/v1");
            assert!(needs_binding(&pref, custom, &creds));
            creds.base_url = "http://10.1.2.3:9019".into();
            creds.api_key.push('2');
            assert!(needs_binding(&pref, custom, &creds));
        }
    }

    #[test]
    fn bindings_do_not_follow_another_host_or_identity() {
        let mut creds = Credentials {
            base_url: "https://a.example".into(),
            api_key: "fixture".into(),
        };
        let mut pref = Preferences::default();
        assert!(!needs_binding(&pref, false, &creds));
        assert!(needs_binding(&pref, true, &creds));
        pref.binding = Some(source_id(&creds));
        assert!(!needs_binding(&pref, true, &creds));
        creds.base_url = "https://b.example".into();
        assert!(needs_binding(&pref, true, &creds));
        pref.base_url = Some(creds.base_url.clone());
        pref.binding = Some(source_id(&creds));
        creds.api_key.push('2');
        assert!(needs_binding(&pref, false, &creds));
    }

    #[test]
    fn commit_preserves_old_settings_and_compensates_failed_promotion() {
        let path = std::env::temp_dir().join(format!("usage-test-{}.json", std::process::id()));
        let old = Preferences {
            minutes: Some(10),
            ..Default::default()
        };
        let new = Preferences {
            minutes: Some(30),
            ..Default::default()
        };
        commit(&path, &old, || Ok(()), || unreachable!()).unwrap();
        assert!(commit(&path, &new, || Err("cancel".into()), || unreachable!()).is_err());
        assert_eq!(
            serde_json::from_slice::<Preferences>(&fs::read(&path).unwrap())
                .unwrap()
                .minutes,
            Some(10)
        );
        let restored = std::cell::Cell::new(false);
        let result = commit(
            &path,
            &new,
            || {
                fs::remove_file(path.with_extension(format!("{}.tmp", std::process::id())))
                    .unwrap();
                Ok(())
            },
            || {
                restored.set(true);
                Ok(())
            },
        );
        assert!(result.is_err() && restored.get());
        commit(&path, &new, || Ok(()), || unreachable!()).unwrap();
        assert_eq!(
            serde_json::from_slice::<Preferences>(&fs::read(&path).unwrap())
                .unwrap()
                .minutes,
            Some(30)
        );
        fs::remove_file(path).unwrap();
    }
}
