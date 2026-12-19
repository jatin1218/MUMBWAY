import React, { useState } from "react";
import { ref, byName, byCode, routeInfo } from "./transit";
import { timetable } from "./tracking";
import wr from "./wr-ac.json";
const terms = {
  Home: ["होम", "मुख्यपृष्ठ"],
  Trains: ["ट्रेनें", "गाड्या"],
  "Book unreserved demo ticket": ["अनारक्षित डेमो टिकट", "अनारक्षित नमुना तिकीट"],
  Journey: ["यात्रा", "प्रवास"],
  Monthly: ["मासिक पास", "मासिक पास"],
  Quarterly: ["त्रैमासिक पास", "त्रैमासिक पास"],
  Platform: ["प्लेटफॉर्म टिकट", "फलाट तिकीट"],
  "Plan a trip": ["यात्रा", "प्रवास"],
  "My tickets": ["मेरे टिकट", "माझी तिकिटे"],
  History: ["इतिहास", "इतिहास"],
  Help: ["सहायता", "मदत"],
  "Where are you going?": ["कहाँ जाना है?", "कुठे जायचे आहे?"],
  From: ["कहाँ से", "कुठून"],
  To: ["कहाँ तक", "कुठे"],
  Return: ["वापसी", "परतीचा प्रवास"],
  Departure: ["प्रस्थान", "प्रस्थान"],
  Included: ["शामिल", "समाविष्ट"],
  "Add return": ["वापसी जोड़ें", "परतीचे तिकीट जोडा"],
  Class: ["श्रेणी", "वर्ग"],
  "Travel class": ["यात्रा श्रेणी", "प्रवास वर्ग"],
  "First class": ["प्रथम श्रेणी", "प्रथम वर्ग"],
  "Second class": ["द्वितीय श्रेणी", "द्वितीय वर्ग"],
  "AC Local": ["एसी लोकल", "एसी लोकल"],
  Passengers: ["यात्री", "प्रवासी"],
  "Estimated total": ["अनुमानित कुल", "अंदाजित एकूण"],
  "Continue to payment": ["भुगतान करें", "पैसे भरा"],
  Payment: ["भुगतान", "पैसे भरा"],
  "Payment method": ["भुगतान का तरीका", "देयक पद्धत"],
  "Change card": ["कार्ड बदलें", "कार्ड बदला"],
  Card: ["कार्ड", "कार्ड"],
  Pay: ["भुगतान", "भरा"],
  "Estimated fare": ["अनुमानित किराया", "अंदाजित भाडे"],
  "One way": ["एक तरफ़", "एकेरी"],
  "Live tracking": ["लाइव स्थिति", "थेट स्थिती"],
  "Next departures": ["अगली ट्रेनें", "पुढील गाड्या"],
  Timetable: ["समय सारणी", "वेळापत्रक"],
  All: ["सभी", "सर्व"],
  Fast: ["तेज़", "जलद"],
  Slow: ["धीमी", "धीमी"],
  "Find a station": ["स्टेशन खोजें", "स्थानक शोधा"],
  "Demo refund": ["डेमो रिफंड", "नमुना परतावा"],
  "View all": ["सभी देखें", "सर्व पहा"],
  "My ticket": ["मेरा टिकट", "माझे तिकीट"],
  "Route & stops": ["मार्ग और स्टेशन", "मार्ग आणि थांबे"],
  "Train status": ["ट्रेन स्थिति", "गाडीची स्थिती"],
  "Check pending payment": ["भुगतान जाँचें", "देयक तपासा"],
  "Approve demo payment": ["डेमो भुगतान स्वीकार करें", "नमुना देयक मंजूर करा"],
  "Cancel payment": ["भुगतान रद्द करें", "देयक रद्द करा"],
  "View my tickets": ["मेरे टिकट देखें", "माझी तिकिटे पहा"],
};
let lang = localStorage.getItem("mw-language") || "en";
export function tr(s) {
  return terms[s]?.[{ hi: 0, mr: 1 }[lang]] || s;
}
export function Language({ refresh }) {
  return (
    <select
      aria-label="Language"
      value={lang}
      onChange={(e) => {
        lang = e.target.value;
        document.documentElement.lang = lang;
        localStorage.setItem("mw-language", lang);
        refresh(lang);
      }}
    >
      <option value="en">English</option>
      <option value="hi">हिन्दी</option>
      <option value="mr">मराठी</option>
    </select>
  );
}
export async function locate() {
  if (!ref.gps_radius) return {};
  const {
    coords: { latitude, longitude, accuracy },
  } = await new Promise(
    (resolve, reject) =>
      navigator.geolocation?.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        timeout: 12000,
      }) ||
      (!navigator.geolocation && reject(Error("GPS unavailable"))),
  );
  return { latitude, longitude, accuracy };
}
export function dailyRows(r, now, kind = "All", via = "") {
  const [a, b] = r.map((x) => byName[x]);
  const rows = timetable(r, now, false, true).filter(
    (x) =>
      !wr[x.number] &&
      (!via || x.stops.some((s) => s.code === byName[via] && s.halt)),
  );
  for (const [number, stops] of Object.entries(wr)) {
    let i = stops.findIndex((x) => x[0] === a),
      j = stops.findIndex((x) => x[0] === b);
    if (
      i >= 0 &&
      j > i &&
      (!via || stops.slice(i, j + 1).some((s) => s[0] === byName[via]))
    )
      rows.push({
        number,
        ac: true,
        minutes: stops[i][1],
        duration: (stops[j][1] - stops[i][1] + 1440) % 1440,
        end: byCode[stops.at(-1)[0]],
      });
  }
  const n = routeInfo(r, via).stops.length;
  const list = rows
    .map((x) => ({
      ...x,
      minutes: x.minutes ?? (Math.floor(x.departure / 60000) + 330) % 1440,
      kind: x.ac ? "AC" : x.halts < n ? "Fast" : "Slow",
    }))
    .filter((x) => kind === "All" || x.kind === kind)
    .sort((a, b) => a.minutes - b.minutes);
  return list;
}
export function Board({ r, now, track, ac, via }) {
  const [kind, pick] = useState(ac ? "AC" : "All"),
    [limit, more] = useState(16);
  const list = dailyRows(r, now, kind, via);
  const clock = (m) =>
    String(Math.floor(m / 60) % 24).padStart(2, "0") +
    ":" +
    String(m % 60).padStart(2, "0");
  return (
    <>
      <div className="modes">
        {["All", "Fast", "Slow", "AC"].map((x) => (
          <button
            key={x}
            aria-pressed={kind === x}
            onClick={() => {
              pick(x);
              more(16);
            }}
          >
            {tr(x)}
          </button>
        ))}
      </div>
      <p>{list.length} direct matches · IST · Archive only</p>
      <small>
        Fast and slow are inferred from stops on this section. AC covers
        selected Western down trains from May 2026. Weekend services may differ.
        Check before travel.
      </small>
      <p>
        <a
          href="https://wr.indianrailways.gov.in/offerings/custom/Mumbai%20Suburban/preview/523"
          target="_blank"
          rel="noreferrer"
        >
          Western Railway
        </a>{" "}
        ·{" "}
        <a
          href="https://cr.indianrailways.gov.in/offerings/schemes-and-services/preview/1122"
          target="_blank"
          rel="noreferrer"
        >
          Central Railway
        </a>
      </p>
      {list.map((x, i) =>
        i < limit ? (
          <div className="schedule" key={x.number}>
            <b>
              {clock(x.minutes)} → {clock(x.minutes + x.duration)}
            </b>
            <span>
              {tr(x.kind)} · {x.number}
            </span>
            <small>
              To {x.end} · {x.duration} min
            </small>
          </div>
        ) : null,
      )}
      {limit < list.length && (
        <button className="text" onClick={() => more(limit + 24)}>
          Show more
        </button>
      )}
      <button className="text trackLink" onClick={() => track(r)}>
        {tr("Live tracking")}
      </button>
    </>
  );
}
