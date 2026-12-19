export default `
.rr-auto{display:flex;align-items:center;justify-content:space-between;color:#475569;font-size:12px;margin:-5px 0 12px;border-bottom:1px solid #eee;padding-bottom:7px}.rr-auto button{background:#fff2f0;border:0;color:#b42318;padding:6px 12px;border-radius:8px;font-weight:800;font-size:12px}.rr .rr-age{color:white}
.rr{margin:10px 0 24px;border:1px solid #e2e6ec;border-radius:18px;overflow:hidden;overflow-wrap:anywhere;font-size:14px;background:#ffffff;box-shadow:0 8px 24px rgba(23,27,36,0.06);line-height:1.5;font-variant-numeric:tabular-nums;color:#171b24;width:100%;max-width:100%;box-sizing:border-box}
.rr-top,.rr-title,.rr-row,.rr-tags,.rr summary,.rr-top button,.rr-top-meta{display:flex;align-items:center;gap:8px}
.rr-top,.rr-row{justify-content:space-between}
.rr-top{background:#c82517;color:#ffffff;padding:10px 16px;font-size:13px;flex-wrap:wrap;gap:10px}
.rr-top.is-warn{background:#9a3412}
.rr-top-meta{flex-wrap:wrap;gap:8px}
.rr-age{font-size:11px;font-weight:700;background:rgba(255,255,255,0.2);padding:2px 8px;border-radius:999px;white-space:nowrap}
.rr-top button{color:#c82517;background:#ffffff;border:1px solid rgba(255,255,255,0.7);padding:6px 12px;border-radius:10px;gap:6px;font-size:12px;font-weight:800;white-space:nowrap}
.rr-top button:disabled{opacity:0.65;cursor:not-allowed}
.rr-top button svg{width:14px;height:14px}
.rr-spin{animation:rrSpin 0.9s linear infinite}
@keyframes rrSpin{to{transform:rotate(360deg)}}
.rr-loading{font-size:13px;color:#525c6e;margin:10px 0}
.rr-body{padding:18px 18px 16px;min-width:0}
.rr-title{gap:12px;margin-bottom:14px}
.rr-title-icon{display:inline-flex;align-items:center;justify-content:center;background:#fff2f0;color:#e93221;border:1px solid #fad2cd;border-radius:13px;width:44px;height:44px;flex-shrink:0}
.rr-title-icon svg{width:22px;height:22px}
.rr-title strong{font-size:19px;letter-spacing:-0.35px;line-height:1.3;display:block;color:#171b24}
.rr small{display:block;color:#525c6e;line-height:1.5;font-size:12px}
.rr-title small{font-weight:700;margin-bottom:2px;font-size:12px;color:#c82517}
.rr-tags{flex-wrap:wrap;margin-bottom:14px;gap:8px}
.rr-tags b{background:#e6f6ef;color:#0a6e4d;border:1px solid #b7e4d1;border-radius:999px;padding:4px 11px;font-size:12px;font-weight:800}
.rr-tags .wait{background:#fff3dd;color:#8a4b00;border-color:#f6d59a}
.rr-tags .done{background:#edf4fc;color:#1d4e89;border-color:#c6dbf5}
.rr-tags .err{background:#fef3f2;color:#b42318;border-color:#f5c2bf}
.rr-tags .prov-gps{background:#e6f6ef;color:#0a6e4d;border-color:#86efac}
.rr-tags .prov-est{background:#fff3dd;color:#8a4b00;border-color:#fcd34d}
.rr-tags .prov-wait{background:#fff2f0;color:#c82517;border-color:#f5c2bf}
.rr-tags .prov-done{background:#edf4fc;color:#1d4e89;border-color:#c6dbf5}
.rr-notice,.rr-stale{display:flex;align-items:flex-start;gap:9px;padding:10px 12px;border-radius:12px;font-size:13px;line-height:1.45;margin:0 0 14px}
.rr-notice svg,.rr-stale svg{width:16px;height:16px;flex-shrink:0;margin-top:2px}
.rr-notice.wait{background:#fff2f0;border:1px solid #f5c2bf;color:#7f1d1d}
.rr-notice.warn,.rr-stale{background:#fff3dd;border:1px solid #f6d59a;color:#78350f}
.rr-cache-note{background:#f2f4f7;border:1px solid #e2e6ec;color:#525c6e;border-radius:10px;padding:7px 11px;font-size:12px;margin:0 0 14px}
.rr-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:0 0 14px}
.rr-metric{background:#f6f7f9;border:1px solid #e2e6ec;border-radius:12px;padding:9px 11px;min-width:0}
.rr-metric>span{display:block;font-size:11px;font-weight:700;color:#525c6e;text-transform:uppercase;letter-spacing:0.03em;margin-bottom:3px}
.rr-metric>strong{display:flex;align-items:baseline;flex-wrap:wrap;gap:5px;font-size:14px;line-height:1.3;color:#171b24}
.rr-metric>small{margin-top:2px;font-size:11px;color:#525c6e}
.rr-progress{margin:0 0 14px}
.rr-progress-meta{display:flex;justify-content:space-between;gap:8px;margin-bottom:5px}
.rr progress{width:100%;height:8px;accent-color:#e93221;display:block}
.rr-row{border-top:1px solid #e2e6ec;padding:12px 0;font-size:13px;gap:14px}
.rr-row>span{color:#525c6e;flex-shrink:0;max-width:42%}
.rr-row>:last-child{text-align:right}
.rr-row small{margin-top:3px;font-size:12px}
.rr-path{margin:14px 0 10px}
.rr-path>small{margin-bottom:8px;font-weight:700;color:#525c6e}
.rr details{padding:0;margin:0;border-top:1px solid #e2e6ec}
.rr details:last-child{border-bottom:1px solid #e2e6ec}
.rr summary{list-style:none;font-size:14px;font-weight:800;cursor:pointer;color:#c82517;padding:14px 0;gap:9px}
.rr summary::-webkit-details-marker{display:none}
.rr summary svg{width:17px;height:17px;flex-shrink:0}
.rr summary:after{content:'+';margin-left:auto;font-size:19px;font-weight:600;color:#525c6e}
.rr details[open] summary:after{content:'−'}
.rr-count{font-size:11px;color:#c82517;background:#fff2f0;border:1px solid #fad2cd;border-radius:7px;padding:2px 7px;font-weight:800;white-space:nowrap}
.rr-count.gps{color:#0a6e4d;background:#e6f6ef;border-color:#b7e4d1}
.rr-count.est,.rr-count.wait{color:#8a4b00;background:#fff3dd;border-color:#f6d59a}
.rr-map-wrap{position:relative;margin-bottom:10px;border-radius:12px;overflow:hidden;border:1px solid #e2e6ec;background:#f2f4f7;width:100%}
.rr-map{height:clamp(350px,52vh,520px);width:100%;min-width:0;isolation:isolate}
.rr-map .leaflet-overlay-pane svg{width:auto;height:auto;max-width:none;stroke-width:initial}
.rr-map-controls{position:absolute;top:10px;right:10px;z-index:500;display:flex;align-items:center;gap:6px;flex-wrap:nowrap}
.rr-map-btn{background:#ffffff;color:#c82517;border:1px solid #e2e6ec;border-radius:8px;padding:5px 9px;font-size:11px;font-weight:800;gap:5px;box-shadow:0 2px 8px rgba(23,27,36,0.14);white-space:nowrap}
.rr-map-btn.active{background:#c82517;border-color:#c82517;color:#ffffff}
.rr-map-btn svg{width:13px;height:13px;flex:none}
.rr-st-label-wrap{background:transparent;border:0;pointer-events:none}
.rr-st-label{display:inline-flex;width:max-content;align-items:center;gap:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-family:Manrope,system-ui,-apple-system,sans-serif;font-size:11px;line-height:1.15;font-weight:700;padding:2px 6px;border-radius:6px;background:rgba(255,255,255,0.95);color:#171b24;border:1px solid #cbd5e1;box-shadow:0 1px 5px rgba(15,23,42,0.18);pointer-events:none}
.rr-st-label span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rr-st-label em{font-style:normal;font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:0.02em;padding:1px 4px;border-radius:4px;background:#f2f4f7;color:#525c6e;flex-shrink:0}
.rr-st-label.is-current{background:#c82517;color:#ffffff;border-color:#991b1b;font-weight:800;font-size:11.5px;padding:3px 7px;box-shadow:0 2px 8px rgba(200,37,23,0.4)}
.rr-st-label.is-current em{background:rgba(255,255,255,0.22);color:#ffffff}
.rr-st-label.is-next{background:#fef3c7;color:#78350f;border-color:#b45309;font-weight:800;font-size:11.5px;padding:3px 7px}
.rr-st-label.is-next em{background:#b45309;color:#ffffff}
.rr-st-label.is-origin,.rr-st-label.is-dest{background:#ffffff;color:#171b24;border:1.5px solid #c82517;font-weight:800;font-size:11px;padding:2px 6px}
.rr-st-label.is-origin em,.rr-st-label.is-dest em{background:#fff2f0;color:#c82517}
.rr-st-label.is-halt.is-passed{color:#64748b;border-color:#e2e6ec;background:rgba(255,255,255,0.88)}
.rr-st-label.is-pass{font-size:10px;font-weight:600;font-style:italic;padding:1px 5px;color:#475569;background:rgba(248,250,252,0.9);border:1px dashed #94a3b8;box-shadow:none}
.rr-board-panel{margin:10px 0 12px;border:1px solid #e2e6ec;border-radius:14px;padding:10px 12px;background:#f9fafb}
.rr-board-route-ctrl{display:grid;gap:8px}
.rr-board-route-ctrl .rr-board{display:flex;justify-content:center;width:100%;padding:8px;font-size:13px;font-weight:800;color:#c82517;margin:0}
.rr-board-label{display:grid;gap:5px;font-size:11px;font-weight:700;color:#525c6e;text-transform:uppercase;letter-spacing:0.03em}
.rr-board-select{width:100%;min-height:40px;padding:8px 10px;border:1px solid #cdd4de;border-radius:10px;background:#ffffff;color:#171b24;font-size:13px;font-weight:700;text-transform:none;letter-spacing:0}
.rr-board-select:focus{outline:2px solid #e93221;outline-offset:1px;border-color:#e93221}
.rr-board-empty{margin:2px 0;font-size:13px;color:#525c6e;background:#ffffff;border:1px dashed #cdd4de;border-radius:10px;padding:9px 11px;text-align:center}
.rr-back-train{margin-top:12px;width:100%;padding:8px 12px;border-radius:10px;border:1px solid #fad2cd;background:#fff2f0;color:#c82517;font-size:13px;font-weight:800}
.rr-train-icon-wrap{background:transparent;border:0}
.rr-train-pin{width:34px;height:34px;border-radius:999px;background:#e93221;color:#ffffff;border:3px solid #ffffff;box-shadow:0 3px 12px rgba(200,37,23,0.5);display:flex;align-items:center;justify-content:center}
.rr-train-pin svg{width:17px;height:17px;flex:none;stroke-width:2.2}
.rr-train-pin.is-est{background:#d92d20;border-style:dashed;border-color:#fef08a}
.rr-train-pin.is-wait{background:#c82517;box-shadow:0 0 0 4px rgba(233,50,33,0.2),0 3px 10px rgba(200,37,23,0.35)}
.rr-train-pin.is-gps{background:#e93221;box-shadow:0 0 0 4px rgba(10,110,77,0.3),0 3px 10px rgba(200,37,23,0.45)}
.rr-train-pin.is-done{background:#1d4e89;box-shadow:0 3px 10px rgba(29,78,137,0.4)}
.rr-legend{display:flex;flex-wrap:wrap;gap:6px 12px;margin:6px 0 8px;font-size:11px;color:#525c6e;font-weight:700}
.rr-legend span{display:inline-flex;align-items:center;gap:5px}
.rr-legend .dot{display:inline-block;width:10px;height:10px;border-radius:50%;border:2px solid #475569;background:#fff}
.rr-legend .dot.train{background:#e93221;border-color:#fff;box-shadow:0 0 0 1.5px #c82517}
.rr-legend .dot.passed{background:#fecaca;border-color:#991b1b}
.rr-legend .dot.next{background:#fef3c7;border-color:#b45309}
.rr-legend .dot.upcoming{background:#ffffff;border-color:#475569}
.rr-legend .dot.pass{width:7px;height:7px;background:#e2e8f0;border:1px solid #64748b}
.rr-map-note{padding-bottom:14px}
.rr-filter-row{display:flex;gap:6px;margin:2px 0 12px;flex-wrap:wrap}
.rr-filter-row button{padding:5px 10px;border-radius:8px;font-size:12px;font-weight:700;border:1px solid #e2e6ec;background:#f6f7f9;color:#525c6e}
.rr-filter-row button.active{background:#c82517;border-color:#c82517;color:#ffffff}
.rr-timeline{padding-bottom:6px}
.rr-stop{position:relative;margin-left:10px;padding:0 0 18px 18px;border-left:2px solid #e2e6ec}
.rr-stop:before{content:'';position:absolute;left:-6px;top:6px;width:10px;height:10px;border-radius:50%;background:#ffffff;border:2px solid #64748b;box-shadow:0 0 0 3px #ffffff;box-sizing:border-box}
.rr-stop:last-child{border-color:transparent;padding-bottom:8px}
.rr-stop.passed{border-left-color:#f5c2bf}
.rr-stop.passed:before{background:#fecaca;border-color:#991b1b}
.rr-stop.passed .rr-name strong{color:#525c6e}
.rr-stop.here{color:#c82517}
.rr-stop.here:before{background:#e93221;border-color:#c82517;width:12px;height:12px;left:-7px;top:5px}
.rr-stop.next:before{background:#fef3c7;border-color:#b45309}
.rr-stop.nonhalt:before{width:7px;height:7px;left:-4.5px;top:8px;background:#e2e8f0;border-width:1.5px}
.rr-stop.nonhalt .rr-name strong{font-weight:600;font-size:13px;color:#525c6e}
.rr-name{display:flex;align-items:baseline;justify-content:space-between;gap:6px;flex-wrap:wrap;font-size:15px}
.rr-name>div{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.rr-code{font-style:normal;font-size:11px;font-weight:800;color:#525c6e;background:#f2f4f7;border-radius:5px;padding:1px 5px}
.rr-stop-badges{display:flex;gap:5px;flex-wrap:wrap;align-items:center}
.rr-stop-badges span{font-size:11px;color:#525c6e;background:#f2f4f7;border-radius:6px;padding:2px 7px;font-weight:700;white-space:nowrap}
.rr-pill.here{background:#fff2f0;color:#c82517;border:1px solid #f5c2bf}
.rr-pill.wait{background:#fff3dd;color:#8a4b00}
.rr-pill.next{background:#fef3c7;color:#92400e}
.rr-pill.done{background:#edf4fc;color:#1d4e89}
.rr-pill.muted{background:#f2f4f7;color:#64748b}
.rr-times{display:flex;flex-wrap:wrap;gap:4px 14px;margin-top:5px;font-size:12px;color:#525c6e;align-items:center}
.rr-times b{color:#171b24;font-weight:700}
.rr-prov-tag{font-style:normal;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.03em;padding:1px 5px;border-radius:4px;margin-left:4px;background:#f2f4f7;color:#525c6e}
.rr-prov-tag.observed{background:#e6f6ef;color:#0a6e4d}
.rr-prov-tag.predicted{background:#edf4fc;color:#1d4e89}
.rr-prov-tag.estimated{background:#fff3dd;color:#8a4b00}
.rr-prov-tag.scheduled{background:#f2f4f7;color:#525c6e}
.rr-sched-ref{font-style:normal;color:#64748b;margin-left:4px;font-size:11px}
.rr-late-text{color:#b42318;font-weight:700}
.rr-foot{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 12px;margin-top:10px;padding-top:10px;border-top:1px solid #f2f4f7}
.rr-quota{font-weight:700;color:#525c6e}
dialog:has(.tracking){width:min(620px,96vw);max-width:96vw}
.tracking .rr-board{display:flex;justify-content:center;width:100%;margin:9px 0 14px;padding:10px;font-size:14px}
@media(max-width:600px){
dialog:has(.tracking){width:100%;max-width:100%}
.rr-body{padding:15px 13px}
.rr-title strong{font-size:17px}
.rr-top{padding:9px 12px}
.rr-metrics{grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
.rr-map{height:360px}
.rr-map-controls{top:8px;right:8px;gap:4px}
.rr-map-btn{padding:4px 7px;font-size:10.5px}
.rr-st-label{font-size:10.5px;padding:2px 5px}
.rr-st-label.is-current,.rr-st-label.is-next{font-size:10.5px;padding:2px 6px}
.rr summary{font-size:14px;gap:7px}
.rr-times{gap:4px 10px}
.rr-row{gap:10px;font-size:13px}
.rr-name{font-size:14px}
}
@media(max-width:360px){
.rr-title-icon,.rr summary>svg{display:none}
.rr-metrics{grid-template-columns:1fr 1fr}
.rr-metric{padding:8px 9px}
.rr-metric>strong{font-size:13px}
}
.rr{container-type:inline-size}
@container (min-width:345px) and (max-width:500px){
.rr-metrics{grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.rr-metric{padding:8px 7px}
.rr-metric>span{font-size:10px;letter-spacing:0}
.rr-metric>strong{font-size:12px}
.rr-map{height:clamp(380px,52vh,480px)}
}
`;
