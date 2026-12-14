# myBCIT Schedule Exporter

**Put your BCIT timetable on the calendar you already use.** Export straight to Google Calendar or download an `.ics` file for Apple Calendar, Outlook, and other calendar apps.

[**Install from the Chrome Web Store**](https://chromewebstore.google.com/detail/mybcit-schedule-exporter/lkegmkmhkoggjbonpahchhenlikjonhe) · [Report a bug](https://github.com/Shexter/BCITSchedDownload/issues)

![Illustrated example: a myBCIT timetable becomes calendar events through Google Calendar or an ICS download.](docs/images/schedule-export-flow.svg)

![Dashboard chart: weekly users reached 94 on December 10, 2026; installs in the last 90 days grew 546.15% to 1.26K; the store rating is 4.78 out of 5.](docs/images/metrics-snapshot.svg)

<sub>Chrome Web Store dashboard snapshots, December 2026. The weekly-user line is an approximate visual trace; its latest plotted value is 94 on December 10. The 1.72K install count is for the last year. The install comparison uses an estimated previous-period count derived from the rounded total and reported growth rate. Rating is a current snapshot.</sub>

## Get started

1. [Install the extension](https://chromewebstore.google.com/detail/mybcit-schedule-exporter/lkegmkmhkoggjbonpahchhenlikjonhe).
2. Sign in to myBCIT and open **Student Self Service → Student Detail Schedule**.
3. Choose **Term-long** for a recurring timetable or **This week only** if class times or rooms change week to week.
4. Select **Add to Google Calendar** or **Download .ics file**. Import the downloaded file in your calendar app.

### Built for real timetables

A lab that ends in March shouldn’t keep showing up in April. Term-long export uses each class’s date range when creating recurring events. Weekly export is better for rotating labs and changing rooms. Events include course names, times, and locations when available.

### Privacy

The schedule is parsed in your browser. The exporter has no backend that stores timetables. Google Calendar export uses Google sign-in; **downloading an `.ics` file doesn’t require a Google account**. This is a student-built tool, not an official BCIT product.

## Develop locally

- In Chrome, open `chrome://extensions`, enable **Developer mode**, and choose **Load unpacked**. Select the repository folder.
- Run `npm run check` with Node.js 18 or newer to run lint checks and tests.
- For Google sign-in setup, see [OAuth setup](OAUTH_SETUP.md). See the [Firefox port runbook](FIREFOX_PORT_RUNBOOK.md) before changing extension IDs or redirect URIs.

[MIT License](LICENSE)
