// Which Chrome the browser tests launch (playwright-core does not download browsers).
//
// By default Playwright's "chrome" channel: the Google Chrome installed in its standard place
// (on Windows, Program Files or the per-user install). Set CHROME to the full path of
// chrome.exe to use another one, e.g. in PowerShell:
//   $env:CHROME = 'D:\Apps\Chrome\chrome.exe'
export function chromeOptions() {
  return process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' };
}
