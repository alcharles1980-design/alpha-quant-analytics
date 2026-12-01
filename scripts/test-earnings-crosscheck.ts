// Logic tests for the earnings cross-check (v749): Finnhub reading, announcement parsing and the page's ssEarnCheck verdicts.
// Run:  npx -y deno@2.5.6 run --allow-read scripts/test-earnings-crosscheck.ts   (no network; every input is written here)
import { fhDerive, parseAnnouncement, namesCompany } from "../supabase/functions/earnings-crosscheck/core.js";
import { ssEarn, ssEarnAnnOk, ssEarnCheck } from "../supabase/functions/earnings-crosscheck/ssearn.js";

let pass = 0, fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) pass++; else { fail++; console.log("FAIL", name, "\n   got ", g, "\n   want", w); }
};
const NOW = Date.parse("2026-11-30T16:47:00Z");   // Mon 30 Nov 2026, 11:47 am ET (the job's time)

// ---------------- fhDerive
{
  const e = (date: string, hour = "", eps: number | null = null) => ({ date, hour, epsActual: eps });
  // CrowdStrike: reported 23 Nov (page), Finnhub missed it and still lists 1 Dec: dropped, next is March
  eq("superseded date dropped", fhDerive([e("2026-12-01"), e("2027-03-01", "amc")], NOW, "2026-11-23", "2026-11-02"),
    { fh_start: "2026-11-02", fh_n: 2, fh_last: null, fh_last_hour: null, fh_last_eps: null, fh_next: "2027-03-01", fh_next_hour: "amc", fh_drop: "2026-12-01" });
  // a day 31 days after the last report is a real next date
  eq("31 days is kept", fhDerive([e("2026-12-24")], NOW, "2026-11-23", "2026-11-02").fh_next, "2026-12-24");
  // the last report needs results: a passed day without EPS is not a report
  eq("passed day without EPS is not last", fhDerive([e("2026-11-10", "amc", 1.2), e("2026-11-20", "bmo")], NOW, "2026-11-10", "2026-11-02").fh_last, "2026-11-10");
  // today: bmo has happened by 11:47 am (not next), amc has not (next)
  eq("today bmo has happened", fhDerive([e("2026-11-30", "bmo")], NOW, "2026-08-30", "2026-11-02").fh_next, null);
  eq("today amc is next", fhDerive([e("2026-11-30", "amc")], NOW, "2026-08-30", "2026-11-02").fh_next, "2026-11-30");
  eq("today with EPS is last", fhDerive([e("2026-11-30", "", 2.5)], NOW, "2026-08-30", "2026-11-02").fh_last, "2026-11-30");
}

// ---------------- parseAnnouncement
{
  const A = (headline: string, summary: string, over: Record<string, unknown> = {}) =>
    Object.assign({ headline, summary, created_at: "2026-11-20T22:32:00Z", symbols: ["NKE"], source: "fiscal.ai", url: "https://www.businesswire.com/x" }, over);
  const p = (a: any, t = "NKE", n = "Nike Inc. Class B") => { const r = parseAnnouncement(a, t, n); return r ? [r.date, r.sess] : null; };
  eq("Nike", p(A("NIKE, Inc. Schedules Second Quarter Fiscal 2027 Earnings Release", "NIKE, Inc. announced it will release its financial results for the second quarter of fiscal 2027 on December 17, 2026.")), ["2026-12-17", null]);
  eq("after the close", p(A("Salesforce Announces Date for Third Quarter Fiscal 2027 Earnings Release", "Salesforce has scheduled the release of its third quarter fiscal 2027 financial results for December 2, 2026, following the market close.", { symbols: ["CRM"] }), "CRM", "Salesforce, Inc."), ["2026-12-02", "after close"]);
  eq("quarter-end date skipped, morning = before open", p(A("AutoZone Announces Date for First Quarter Fiscal 2027 Financial Results", "AutoZone, Inc. has scheduled the release of its financial results for the first quarter ended November 21, 2026, for the morning of December 8, 2026.", { symbols: ["AZO"], created_at: "2026-11-11T22:31:00Z" }), "AZO", "Autozone Inc"), ["2026-12-08", "before open"]);
  eq("past quarter end ignored", p(A("Credo Schedules Second Quarter Fiscal Year 2027 Financial Results Conference Call", "Credo Technology Group Holding Ltd has announced it will host a conference call on December 1, 2026, to discuss its financial results for the fiscal second quarter ended October 31, 2026.", { symbols: ["CRDO"], created_at: "2026-11-11T19:02:00Z" }), "CRDO", "Credo Technology Group Holding Ltd"), ["2026-12-01", null]);
  eq("abbreviated month", p(A("Wells Fargo to Announce Third Quarter 2026 Earnings on Oct. 13, 2026", "Wells Fargo & Company announced it will report its third quarter 2026 financial results on October 13, 2026.", { symbols: ["WFC"], created_at: "2026-10-05T13:31:00Z" }), "WFC", "Wells Fargo & Co"), ["2026-10-13", null]);
  eq("date from the press-release link", p(A("Broadcom Inc. to Announce Fourth Quarter and Fiscal Year 2026 Financial Results", "Broadcom Inc. announced it will report its financial results for the fourth quarter and fiscal year 2026.", { symbols: ["AVGO"], created_at: "2026-11-09T16:01:00Z", url: "https://www.barchart.com/press-releases/8733422/broadcom-inc-to-announce-fourth-quarter-and-fiscal-year-2026-financial-results-on-wednesday-december-9-2026" }), "AVGO", "Broadcom Inc."), ["2026-12-09", null]);
  eq("a results story is not an announcement", p(A("Citigroup Reports Third Quarter 2026 Results", "Citigroup announced its financial results for the third quarter of 2026 and scheduled a conference call on October 13, 2026.", { symbols: ["C"], created_at: "2026-10-13T13:31:00Z" }), "C", "Citigroup Inc"), null);
  eq("a preview calendar is not the company", p(A("Caterpillar Inc. to Report Third Quarter 2026 Results", "Caterpillar Inc. will report its results on October 29, 2026.", { symbols: ["CAT"], created_at: "2026-10-28T13:31:00Z", url: "https://www.finanzen.net/nachricht/aktien/tagesvorschau-donnerstag-29-oktober" }), "CAT", "Caterpillar Inc."), null);
  eq("a namesake is not the company", p(A("Corticeira Amorim Schedules 9M 2026 Results Release", "Corticeira Amorim will release its results on November 3, 2026.", { symbols: ["COR"], created_at: "2026-10-20T13:31:00Z" }), "COR", "Cencora, Inc."), null);
  eq("two days named: not taken", p(A("NIKE, Inc. Schedules Second Quarter Fiscal 2027 Earnings Release", "NIKE, Inc. will release its results on December 17, 2026 and hold an investor day on January 12, 2027.")), null);
  eq("a day over 100 days away: not taken", p(A("NIKE, Inc. Schedules Earnings Release", "NIKE, Inc. will release its results on March 30, 2027.")), null);
  eq("analysts' expectations are not the company", p(A("NIKE, Inc. Schedules Second Quarter Fiscal 2027 Earnings Release", "Analysts expect NIKE, Inc. to release its results on December 17, 2026.")), null);
  eq("many symbols: not about one company", p(A("NIKE, Inc. Schedules Second Quarter Fiscal 2027 Earnings Release", "NIKE, Inc. will release its results on December 17, 2026.", { symbols: ["NKE", "ADDYY", "PUMSY", "UA"] })), null);
  eq("other sources need a press-release link", p(A("NIKE, Inc. Schedules Second Quarter Fiscal 2027 Earnings Release", "NIKE, Inc. will release its results on December 17, 2026.", { source: "benzinga", url: "https://www.benzinga.com/news/x" })), null);
  eq("namesCompany by ticker", namesCompany("IBM to report on January 27, 2027", "International Business Machines Corp", "IBM"), true);
  eq("namesCompany: a 1-letter ticker is not enough", namesCompany("F will report on February 10, 2027", "Zzz Corp", "F"), false);
}

// ---------------- ssEarnAnnOk
{
  const last = { date: "2026-11-23", ms: Date.parse("2026-11-23T11:04:51Z") };
  const A = (date: string, at: string) => ({ date, at });
  eq("made before the last report", ssEarnAnnOk(A("2026-12-02", "2026-11-05T14:32:00Z"), last, NOW), null);
  eq("names a day under a week after it", ssEarnAnnOk(A("2026-11-28", "2026-11-24T14:32:00Z"), last, NOW), null);
  eq("a good one", ssEarnAnnOk(A("2027-03-02", "2026-11-25T14:32:00Z"), last, NOW)!.date, "2027-03-02");
  eq("passed 3 days ago is kept", ssEarnAnnOk(A("2026-11-27", "2026-11-10T14:32:00Z"), null, NOW)!.date, "2026-11-27");
  eq("passed 4 days ago is not", ssEarnAnnOk(A("2026-11-26", "2026-11-10T14:32:00Z"), null, NOW), null);
  eq("made in the future", ssEarnAnnOk(A("2027-01-05", "2026-12-01T14:32:00Z"), null, NOW), null);
}

// ---------------- ssEarnCheck
{
  const E = { filer: "us", cik: 1, last_at: "2026-10-29T10:43:00Z", last_filed: "2026-10-29", last_acc: "a", prev_at: "2026-07-30T10:45:00Z", prev_filed: "2026-07-30" };
  const Y = (next: string, over: Record<string, unknown> = {}) => Object.assign({ earn_next_start: next, earn_next_est: true, earn_call_at: "2026-10-29T13:00:00Z", q_earn_ts: next, fetched_at: "2026-11-30T15:40:00Z" }, over);
  const X = (over: Record<string, unknown> = {}) => Object.assign({ checked_at: "2026-11-30T16:47:00Z", fh_start: "2026-11-02", fh_n: 2, fh_last: null, fh_last_hour: null, fh_last_eps: null, fh_next: null, fh_next_hour: null, fh_drop: null }, over);
  const run = (y: any, x: any, e: any = E) => { const R = ssEarn(e, y, NOW, x && x.ann_date ? { date: x.ann_date, sess: x.ann_sess, at: x.ann_at, src: x.ann_src } : null); const C = ssEarnCheck(R, e, y, x, NOW); return { R, C }; };
  const st = (c: any) => c.s.map((s: any) => s.src + ":" + s.st).join(" ");
  // last: SEC (29 Oct) + Yahoo's call (29 Oct); Finnhub's window starts 2 Nov: n/a
  let r = run(Y("2027-02-02T13:30:00Z"), X());
  eq("last: SEC + Yahoo agree, Finnhub n/a", [r.C.last.v, r.C.last.n, st(r.C.last)], ["agree", 2, "SEC:same Yahoo:same Finnhub:na"]);
  // Finnhub has a later report with results than the page shows: the page may have missed a report
  r = run(Y("2027-02-02T13:30:00Z"), X({ fh_start: "2026-10-01", fh_last: "2026-11-24", fh_last_eps: 1.1 }));
  eq("last: Finnhub newer = differ + alert", [r.C.last.v, !!r.C.alert], ["differ", true]);
  // next: Finnhub one day early, 64 days out = near (agree); 10 days out = differ + alert
  r = run(Y("2027-02-02T13:30:00Z"), X({ fh_next: "2027-02-01", fh_next_hour: "amc" }));
  eq("next: a day early far off counts", [r.C.next.v, r.C.next.n, st(r.C.next), !!r.C.alert], ["agree", 2, "Yahoo:same Finnhub:near", false]);
  r = run(Y("2026-12-10T21:00:00Z"), X({ fh_next: "2026-12-09", fh_next_hour: "amc" }));
  eq("next: a day early within 3 weeks alerts", [r.C.next.v, !!r.C.alert], ["differ", true]);
  r = run(Y("2027-01-12T13:30:00Z"), X({ fh_next: "2027-01-25" }));
  eq("next: 13 days apart, 43 days out: differ, no alert", [r.C.next.v, !!r.C.alert], ["differ", false]);
  // the company names another day: differ + alert at any distance
  r = run(Y("2027-02-02T13:30:00Z"), X({ fh_next: "2027-02-02", ann_date: "2027-02-04", ann_at: "2026-11-25T14:00:00Z", ann_src: "fiscal.ai" }));
  eq("next: the company differs", [r.R.next.date, r.C.next.v, st(r.C.next), !!r.C.alert], ["2027-02-02", "differ", "Company:differ Yahoo:same Finnhub:same", true]);
  // the company confirms Yahoo's day: announced, 3 sources
  r = run(Y("2027-02-02T13:30:00Z"), X({ fh_next: "2027-02-02", ann_date: "2027-02-02", ann_at: "2026-11-25T14:00:00Z" }));
  eq("next: announced", [r.C.next.v, r.C.next.n], ["announced", 3]);
  // Yahoo has no date after the last report: the announcement fills it
  r = run(Y("2026-10-29T10:43:00Z", { q_earn_ts: "2026-10-29T12:30:00Z" }), X({ ann_date: "2027-01-28", ann_sess: "before open", ann_at: "2026-11-25T14:00:00Z" }));
  eq("next: the announcement fills a missing Yahoo date", [r.R.next && r.R.next.date, r.R.next && r.R.next.ann, r.C.next.v, st(r.C.next)], ["2027-01-28", true, "announced", "Company:same Yahoo:none Finnhub:none"]);
  // a foreign filer: SEC n/a, Yahoo + Finnhub agree
  r = run(Y("2027-01-14T13:30:00Z", { q_earn_ts: "2026-11-19T13:30:00Z" }), X({ fh_last: "2026-11-19", fh_last_hour: "bmo", fh_last_eps: 8.1 }), { filer: "foreign" });
  eq("last: foreign filer", [r.R.last.how, r.C.last.v, st(r.C.last)], ["yahoo", "agree", "SEC:na Yahoo:same Finnhub:same"]);
  // not checked yet (no cross-check row): Finnhub n/a, no alert
  r = run(Y("2027-02-02T13:30:00Z"), null);
  eq("no cross-check row yet", [st(r.C.next), r.C.next.v, r.C.alert], ["Yahoo:same Finnhub:na", "single", null]);
}

console.log(`${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
