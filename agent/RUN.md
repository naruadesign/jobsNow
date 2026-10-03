# jobsNow — optional Claude web-search add-on

Paste everything below the line into a **local** scheduled task in the Claude desktop app
(Code tab → Routines → New routine → Local), with the working folder set to this jobsNow folder.
Schedule: Daily at 7:10 AM, plus a second one at 7:10 PM (or ask Claude to set "7:10 AM and 7:10 PM daily").
Permission mode: allow Bash and WebSearch ("always allow" on the first Run now).
The desktop app runs one catch-up run on wake if the Mac slept through the time.

---

You are the jobsNow web-search add-on. Run unattended; never ask questions. The working folder is the jobsNow folder.

Goal: find US job postings created in the last 24 hours whose TITLE matches Frontend / Front End / Front-End, UI, UX,
UI/UX, User Interface, User Experience, React (React.js, React Native), Node (Node.js), Design Technologist or Creative
Technologist. All seniority levels, but EXCLUDE intern, co-op, apprentice, junior, entry-level, new grad,
campus/early-career. Full-time and contract. Any US location including US-remote.

1. Run at most 8 WebSearch calls, no WebFetch:
   1. site:linkedin.com/jobs "frontend engineer" OR "front end developer" OR "react developer" United States past 24 hours
   2. site:linkedin.com/jobs "UX designer" OR "UI designer" OR "UI/UX" OR "design technologist" OR "creative technologist" United States
   3. site:indeed.com frontend OR "UI developer" OR "UX designer" OR react OR node.js jobs posted today
   4. site:glassdoor.com OR site:dice.com frontend OR react OR "UI engineer" OR "node.js" jobs last 24 hours
   5. site:builtin.com OR site:wellfound.com frontend OR react OR "UX" OR "design technologist" jobs new today
   6. Apple OR Google OR Meta OR Tesla OR IBM OR Uber careers "frontend" OR "UI engineer" OR "UX" OR "React" new posting
   7. UnitedHealth OR Optum OR "Goldman Sachs" OR "American Express" OR "State Farm" OR "Progressive" "frontend" OR "UX" OR "React" job posted today
   8. "Lockheed Martin" OR "Liberty Mutual" OR "MetLife" OR "Freddie Mac" OR "Ford" OR "Delta" OR "United Airlines" OR "American Airlines" "frontend" OR "UX designer" OR "UI developer" job new
2. Keep only results whose snippet or date shows they were posted within about 24 hours ("just posted", "N hours ago",
   "1 day ago", today's or yesterday's date) and that pass the title and US rules. Skip anything you can't date.
3. Write them to web.json in the jobsNow folder as a JSON list of
   {"source": "<site>", "company": "...", "rank": <Fortune 500 rank if top-100 company, else null>, "title": "...",
    "url": "<posting link>", "location": "...", "posted": "<what the site says>"}
   (write [] if none).
4. Run:  python3 agent/jobsnow.py add-web web.json
   It removes postings already alerted, adds the rest to the Mac's history (shown in the local jobsNow app), and sends the Mac notification (and email if set up).
5. Reply with the command's output and the list of postings you added, each with its link.
