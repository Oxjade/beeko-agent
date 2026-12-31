---
name: update-server
description: Install the waiting updates of this server, then check that everything still runs.
os: linux
---
Use this for "update the server", "install the updates", "are there security updates".

Steps
1. Call computer_status. Note how many updates wait, how many are for security, and which services have already failed.
   - None waiting: say so and stop.
   - Still counting: say that the number is not known yet, and go on only if the person wants that.
2. Look at your limits. Do they name beeko-update.service?
   - No: give the person the commands for this system and stop. Debian and Ubuntu: sudo apt update && sudo apt upgrade. Fedora: sudo dnf upgrade.
   - Yes: go on.
3. If the person only asked about updates, ask whether to install them now. Say that services can be away for a moment.
4. Run: systemctl start --no-block beeko-update.service
   It installs all waiting updates and goes on without you. That often takes some minutes.
5. Call computer_status once more. If it says they are being installed right now, tell the person that it is at work and that they can ask you again in a few minutes. Do not look again and again.
6. When it is over, compare with step 1 and say:
   - how many updates are left,
   - which services failed since then. If beeko-update.service itself failed, read its log: journalctl -u beeko-update.service -n 50 --no-pager
   - whether a restart is pending, and why.

Never restart the server by yourself, also when a restart is pending. Say that it is pending, and that the person can choose the time.
Never say that the updates are installed only because the command ended without an error.
