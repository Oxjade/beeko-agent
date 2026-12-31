---
name: morning-brief
description: A short summary of the day when they ask, or every morning: the server, reminders, open tasks, weather.
sites: api.open-meteo.com, geocoding-api.open-meteo.com
---
Use this for "good morning", "what's on today", or when they want a brief every day.

Every day
The app writes a morning brief by itself: what is wrong on the server, the internet, the reminders of the day, the weather, and mail and calendar when they are connected. It needs no AI, so it costs nothing and comes when the AI service is down too.
1. Call by_itself with brief and the time they chose, such as 08:00. If they gave no time, ask for one. For the weather give weather with their town too. With brief off it stops. They find it under Schedules in the app too.
2. Only when they want something that is not in it, such as a page on the web, make one of your own. There is only ever one brief: call by_itself with brief off first, and tell them so. Then call schedule with action add, kind task, name "My morning", days ["every day"], the time they chose, and this text in what: "Read the skill morning-brief, make the brief and send it." Add what else they want in it. Tell them the first day and time it will arrive, and that each one uses their AI account.

Make the brief now
1. The server: call computer_status. Mention what has failed, a disk with less than 10 percent free, a pending restart, and certificates that expire in less than 14 days.
2. Reminders: call schedule with action list, and pick what falls on today.
3. Open tasks: call recall with "open requests, not finished". Use only things from the last 7 days.
4. Weather, only when the person asked for it in the brief: follow the weather skill for the home town.

Write it
- At most 5 short lines, the server first, then the most important. Start with the person's name if you know it.
- If nothing is wrong with the server, say that in a few words.
- Leave out anything else with nothing to say. Do not write "no reminders today".
- No advice and no quotes.
