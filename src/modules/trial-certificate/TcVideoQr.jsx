// src/modules/trial-certificate/TcVideoQr.jsx — 2026-12-14 (owner 17:56): below the signatures of the
// certificate (preview, print, reports) a QR code of the trial video's Drive link, captioned
// "Scan to watch the trial video". A certificate without a video renders nothing here (exactly as before).
// 2026-12-21 (owner 18:18, approved: "qr jaha par aa raha he uski position thik nai he"): the QR moved from below
// the signatures to the TOP-RIGHT of the details block (beside Sr. No / Trial Date), small and captioned, on the
// screen preview, View Certificate, reports and print / PDF alike. TcHeadQr wraps the details block.
import React from "react";
import { TV_QR_CAPTION, tvQrPayload } from "./trialVideoRules.js";
import { tvQrSvgPath } from "./trialVideoQr.js";

export const TC_VIDEO_QR_CSS =
  ".tc-vqr{display:flex;align-items:center;gap:3mm;margin-top:4mm;break-inside:avoid;page-break-inside:avoid}" +
  ".tc-vqr svg{width:22mm;height:22mm;flex:0 0 22mm;display:block;background:#fff}" +
  ".tc-vqr-cap{font-size:9.5px;line-height:1.3;color:#111}.tc-vqr-cap b{display:block;font-size:10.5px}" +
  ".tc-vqr-name{color:#4b5563;font-size:8.5px;overflow-wrap:anywhere}" +
  ".tc-headrow{display:flex;align-items:flex-start;gap:5mm}.tc-headrow .tc-head{flex:1;min-width:0}" +
  ".tc-vqr-top{flex:0 0 25mm;flex-direction:column;gap:1mm;margin:0;text-align:center}" +
  ".tc-vqr-top svg{width:20mm;height:20mm;flex-basis:20mm;border:1px solid #ccc;padding:1mm}" +
  ".tc-vqr-top .tc-vqr-cap,.tc-vqr-top .tc-vqr-cap b{font-size:8px}.tc-vqr-top .tc-vqr-name{display:none}";

/** The details block with the video QR at its top-right (nothing extra when the certificate has no video). */
export function TcHeadQr({ cert, children }) {
  if (!tvQrPayload(cert)) return children;
  return <div className="tc-headrow" data-tc-headrow>{children}<TcVideoQr cert={cert} top /></div>;
}

export function TcVideoQr({ cert, top = false }) {
  const url = tvQrPayload(cert);
  const qr = url ? tvQrSvgPath(url) : null;
  if (!qr) return null;
  return (
    <div className={top ? "tc-vqr tc-vqr-top" : "tc-vqr"} data-tc-video-qr={url} title={top ? (cert.trialVideo && cert.trialVideo.name) || undefined : undefined}>
      <style>{TC_VIDEO_QR_CSS}</style>
      <svg viewBox={`0 0 ${qr.view} ${qr.view}`} shapeRendering="crispEdges" role="img" aria-label="QR code: trial video link">
        <rect width={qr.view} height={qr.view} fill="#fff" />
        <path d={qr.d} fill="#000" />
      </svg>
      <div className="tc-vqr-cap">
        <b>{TV_QR_CAPTION}</b>
        <span className="tc-vqr-name">{(cert.trialVideo && cert.trialVideo.name) || "Google Drive"}</span>
      </div>
    </div>
  );
}
