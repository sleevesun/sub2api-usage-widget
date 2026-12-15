import { useLayoutEffect, useRef, useState } from "react";
import { Eye, EyeSlash, X } from "@phosphor-icons/react";
import AppUpdatePanel from "./AppUpdatePanel.jsx";
import { inspectServiceAddress } from "./serviceAddress.js";

export default function SettingsPanel({ keyName, sourceInfo, updater, focusUpdates, onClose, onSave, native }) {
  const dialog = useRef(null);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [name, setName] = useState(keyName);
  const [minutes, setMinutes] = useState(sourceInfo.refreshMinutes);
  const [notify, setNotify] = useState(sourceInfo.notificationsEnabled);
  const [custom, setCustom] = useState(sourceInfo.customBaseUrlConfigured);
  const [address, setAddress] = useState(sourceInfo.customBaseUrlConfigured ? sourceInfo.baseUrl : "");
  const [apiKey, setApiKey] = useState("");
  const [restore, setRestore] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [show, setShow] = useState(false);
  const provider = sourceInfo.providerUrl ?? (!sourceInfo.customBaseUrlConfigured ? sourceInfo.baseUrl : null);
  const target = custom ? address.trim().replace(/\/+$/, "") : provider;
  const changed = custom !== sourceInfo.customBaseUrlConfigured || (custom && target !== sourceInfo.baseUrl);
  const confirmKey = !restore && !apiKey.trim() && sourceInfo.keyConfigured && (changed || sourceInfo.needsConfirmation);
  const validate = Boolean(restore || changed || apiKey.trim() || confirmKey);
  const transport = target ? inspectServiceAddress(target) : {};
  const confirmHttp = validate && !!transport.lanHttp;

  useLayoutEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement;
    element.showModal();
    return () => {
      element.close();
      previous?.focus?.({ preventScroll: true });
    };
  }, []);

  async function submit(event) {
    event.preventDefault();
    if (pending.current) return;
    if (native && !sourceInfo.keyConfigured && !apiKey.trim()) return setError("请输入 API Key，或先配置 Codex。");
    if (custom && !target) return setError("请填写服务地址，或选择跟随 Codex。");
    if (validate && !target) return setError("未找到默认地址，请先配置 Codex 或选择自定义地址。");
    if (transport.error) return setError(transport.error);
    if (confirmHttp && !confirmed) return setError("请确认允许通过内网 HTTP 明文传输 API Key。");
    if (confirmKey && !confirmed) return setError("请核对地址并确认使用当前 Key。");
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await onSave({ displayName: name.trim(), minutes, notifications: notify, restore,
        apiKey: apiKey.trim() || null, baseUrl: custom ? target : null, expectedUrl: target || null,
        confirmed, allowLanHttp: confirmHttp && confirmed });
      onClose();
    } catch (reason) {
      setError(reason?.message || String(reason));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <dialog ref={dialog} className="settings-layer" aria-labelledby="settings-title"
    onCancel={e => { e.preventDefault(); if (!busy) onClose(); }}
    onClick={e => { if (e.target === dialog.current && !busy) onClose(); }}>
    <div className="settings-sheet" data-settings-sheet>
      <div className="settings-header">
        <h2 id="settings-title">面板设置</h2>
        <button type="button" className="icon-button" aria-label="关闭设置" disabled={busy} onClick={onClose}><X size={18}/></button>
      </div>
      <form onSubmit={submit} onChange={() => setError("")}>
        <fieldset disabled={busy}>
          <div className="settings-card">
            <label className="pref-input">显示名称
              <input value={name} maxLength={64} placeholder="可选，例如工作账号" onChange={e => setName(e.target.value)}/>
            </label>
            <div className="pref-line">
              <strong>服务地址</strong>
              <div className="interval-control" role="group" aria-label="服务地址来源">
                {[[false,"跟随 Codex"],[true,"自定义"]].map(([value,label]) =>
                  <button type="button" key={label} aria-pressed={custom === value} disabled={restore}
                    className={custom === value ? "is-selected" : ""}
                    onClick={() => {setCustom(value);setConfirmed(false);setError("");}}>{label}</button>)}
              </div>
            </div>
            {custom ? <label className="pref-input">Sub2API 地址
              <input type="url" required value={address} autoComplete="off" spellCheck={false}
                placeholder="https://your-sub2api.example.com"
                onChange={e => {setAddress(e.target.value);setConfirmed(false);}}/>
            </label> : null}
            <p className="pref-hint">{target ? "查询目标 · " + target : "未配置服务地址"}</p>
            <div className="pref-line"><label htmlFor="key-input">API Key</label>
              <span>{restore ? "将恢复 Codex" : sourceInfo.customKeyConfigured ? "系统凭据库" : sourceInfo.keyConfigured ? "Codex 配置" : "未配置"}</span>
            </div>
            {!restore && <div className="secure-input">
              <input id="key-input" type={show ? "text" : "password"} value={apiKey} disabled={!native}
                onChange={e => {setApiKey(e.target.value);setConfirmed(false);}} autoComplete="off" spellCheck={false}
                placeholder={!native ? "浏览器预览不接收密钥" : sourceInfo.keyConfigured ? "留空保留当前 Key" : "请输入新 Key"}/>
              <button type="button" disabled={!native} aria-label={show ? "隐藏 API Key" : "显示 API Key"} onClick={() => setShow(!show)}>
                {show ? <EyeSlash size={17}/> : <Eye size={17}/>}
              </button>
            </div>}
            {sourceInfo.customKeyConfigured && sourceInfo.codexKeyConfigured &&
              <label className="pref-check"><input type="checkbox" checked={restore} onChange={e => {
                setRestore(e.target.checked);setCustom(e.target.checked ? false : sourceInfo.customBaseUrlConfigured);
                setApiKey("");setConfirmed(false);
              }}/>验证并恢复 Codex 地址与 Key，移除自定义 Key</label>}
            {transport.lanHttp && <p className="save-error">HTTP 会明文传输 API Key 和用量数据，请仅在可信内网使用。</p>}
            {(confirmHttp || (confirmKey && !transport.error)) && <label className="pref-check">
              <input required type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/>
              {confirmHttp ? "我信任上方地址，允许通过 HTTP 发送此 API Key" : "允许使用当前 Key 查询上方地址"}
            </label>}
          </div>
          <div className="settings-card">
            <div className="pref-line">
              <strong>自动刷新</strong>
              <div className="interval-control" role="group" aria-label="自动刷新间隔">
                {[5,10,30].map(value => <button type="button" key={value} aria-pressed={minutes === value}
                  className={minutes === value ? "is-selected" : ""} onClick={() => setMinutes(value)}>{value} 分钟</button>)}
              </div>
            </div>
            <div className="setting-row"><div><strong>低额度提醒</strong><span>美元余额低于 $20 时发送系统通知</span></div>
              <button type="button" role="switch" className={notify ? "switch is-on" : "switch"}
                aria-checked={notify} aria-label="低额度提醒" onClick={() => setNotify(!notify)}><span/></button>
            </div>
          </div>
          {error && <p className="save-error" role="alert">{error}</p>}
          <button type="submit" className="primary-button">{busy ? "正在保存…" : validate ? "验证并保存设置" : "保存设置"}</button>
        </fieldset>
      </form>
      <AppUpdatePanel updater={updater} focusOnMount={focusUpdates}/>
    </div>
  </dialog>;
}
