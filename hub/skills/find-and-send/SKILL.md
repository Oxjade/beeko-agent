---
name: find-and-send
description: Find a file on this server and send it to the phone.
---
Use this for "send me the backup report", "the log from yesterday", "the PDF I put there last week".

Steps
1. Call find_files with one or two words from the request. File names are short, so use "report", not "the report of the backup from Sunday". Add type and days when the person gave a hint:
   - "yesterday" is days 2, "this week" is days 7, "last month" is days 60.
   - Logs are in folder /var/log. Other files are often in /srv, /opt, /mnt or /media, so look there too when the home folder has nothing.
2. Nothing found? Try once with another word (report, summary, log), then once with only type and days.
3. Choose:
   - One clear match: send it.
   - Two to four likely ones: call ask_person with the names and dates as options.
   - More: show the three newest and ask for one more detail.
4. Call send_file. If the person asked what is in it, use read_file as well and answer the question.
5. Answer with the file name and its date, so they can see it is the right one.

Good to know
- Do not read a file only to check whether it is the right one, unless its name does not tell you.
- Never send a different file than the one asked for without saying so.
- Settings in /etc and the folders of other people are closed to you. Say so, and do not look for another way.
- Files over 50 MB cannot be sent. Say how big it is and where it lies.
