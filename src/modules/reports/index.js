// Public surface of modules/reports — the names the app shell and other modules use.
// Import from this file (not from the module's inner files) when you are outside modules/reports/.
export { AtoZMachineReport } from "./AtoZMachineReport.jsx";
export { HistoryPage } from "./HistoryPage.jsx";
export { REPORT_LANGS } from "./i18n.js";
export { CustomerMachineReport, OnHoldReport, PendingJobsReport } from "./MachineReports.jsx";
export { ReportCenterPage } from "./ReportCenterPage.jsx";
export { machineReportRef, printWithTitle, RPT_PERIODS, rptCompany } from "./reportFormat.js";
export { rptCriticalItems, rptWhen } from "./reportFormat.js";   // 2026-12-10: read-only critical serials on the rack (machine-tracker)
export { REPORT_KINDS, REPORT_SECTIONS, SECTION_REPORTS, canEditReportMaster, canOpenReport, reportShows, resolveReportMaster, serializeReportMaster } from "./reportMaster.js";
