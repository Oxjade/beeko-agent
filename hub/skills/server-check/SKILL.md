---
name: server-check
description: Look over the whole server, say what needs attention, and why. Can run on a schedule.
---
Use this for "server status", "is everything fine", "why is the server slow", or to set up a regular check.

Steps
1. Call computer_status once. It shows disk, memory, load, services, containers, updates, a pending restart and certificates. Its last line is a judgement you can rely on.
2. Sort what you see:
   - Needs attention now: a service that has failed or fails again and again, a container that keeps restarting, a disk with less than 10 percent free, a certificate that expires in less than 14 days.
   - Can wait: updates, a pending restart, a disk with less than 20 percent free.
   - Fine: everything else.
3. For a failed service, ask for one command to read its last lines: journalctl -u NAME -n 50 --no-pager
   Look for the first error, not the last. If it says that you do not see messages of the system, you may not read the log yet. Say so, and give the person the command that allows it: sudo usermod -aG systemd-journal beeko, then sudo systemctl restart beeko
4. Suggest the smallest step that fixes the cause. Do not take it before the person agrees. If your limits do not name the command you need, give it to the person instead of trying it.
5. After a fix, call computer_status again. Say it is fixed only when it shows so.

Good to know
- On Debian and Ubuntu the database itself is postgresql@17-main.service, with its own version. postgresql.service only starts it, so it looks fine even when the database has failed.
- Something that could not be read is unknown, not fine. Say so.

Answer
Start with one sentence: healthy, or what needs attention. Then at most 7 lines, one fact in each. Do not list what is fine, unless the person asked for everything.

On a schedule
Call schedule with action add, kind watch, target server. Add every_minutes 60, or at and days when the person named a time. It writes only when something is wrong and once more when it is over, and it works without the AI.

Never restart the whole server, and never restart a database twice in a row. If it fails again, show the error.
