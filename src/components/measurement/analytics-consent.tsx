"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import type { AnalyticsConsentOwner } from "../../lib/measurement/consent";

const copy = {
  en: { title: "Analytics preferences", description: "Optional analytics helps us understand visits. Accepting allows this site's Google Analytics cookies and page and event measurement. You can refuse or change your choice at any time.", accept: "Accept analytics", refuse: "Refuse analytics", revise: "Change analytics preferences", close: "Close preferences", granted: "Analytics accepted.", denied: "Analytics refused." },
  zh: { title: "分析偏好", description: "可选的网站分析帮助我们了解访问情况。接受后，本站会使用 Google Analytics Cookie，并记录页面访问和事件。你可以拒绝或随时修改选择。", accept: "接受分析", refuse: "拒绝分析", revise: "修改分析偏好", close: "关闭偏好设置", granted: "已接受分析。", denied: "已拒绝分析。" },
};

export function AnalyticsConsent({ owner, lang = "en" }: { owner: AnalyticsConsentOwner; lang?: string }) {
  const decision = useSyncExternalStore(owner.subscribe, owner.getDecision, owner.getServerDecision);
  const [editing, setEditing] = useState(false);
  const revise = useRef<HTMLButtonElement>(null);
  const text = lang.startsWith("zh") ? copy.zh : copy.en;
  const expanded = decision === "unknown" || editing;
  function choose(next: "granted" | "denied") {
    owner.setDecision(next);
    setEditing(false);
    revise.current?.focus();
  }
  return (
    <div className="enter-analytics-consent">
      <button ref={revise} type="button" className="enter-consent-revise" aria-expanded={expanded} aria-controls="enter-analytics-preferences" onClick={() => setEditing(!editing)}>{text.revise}</button>
      {expanded && (
        <section id="enter-analytics-preferences" className="enter-consent-panel" role="region" aria-labelledby="enter-analytics-title">
          <h2 id="enter-analytics-title">{text.title}</h2>
          <p>{text.description}</p>
          <div className="enter-consent-actions">
            <button type="button" onClick={() => choose("denied")}>{text.refuse}</button>
            <button type="button" className="enter-consent-accept" onClick={() => choose("granted")}>{text.accept}</button>
            {decision !== "unknown" && <button type="button" onClick={() => { setEditing(false); revise.current?.focus(); }}>{text.close}</button>}
          </div>
        </section>
      )}
      <span className="enter-consent-status" role="status">{decision === "unknown" ? "" : decision === "granted" ? text.granted : text.denied}</span>
    </div>
  );
}
