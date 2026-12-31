---
name: backup-check
description: Prove that the backups work: age, size, and one file restored to a test folder and compared.
os: linux
---
Use this for "are my backups fine", "check the backup", "when was the last backup", "could I get my files back".

Steps
1. Find the backups. Ask recall for "backup" first. Then call find_files with words "backup" and sort newest, in the folder that you know, or in /srv, /var/backups and /mnt. It shows size and date, and needs no yes. Nothing there? Ask the person where they lie. Do not guess that there are none.
2. Look at age and size:
   - The newest one is older than the usual distance between two of them: the job has stopped. systemctl list-timers --all --no-pager shows when it ran last.
   - The newest one is much smaller than the ones before: it was probably cut off.
3. Test the newest one as a whole, and see what is in it:
   - .tar.gz: gzip -t FILE && tar -tzf FILE | head -50
   - a database dump (.dump): pg_restore -l FILE
   - a database dump (.sql.gz): zcat FILE | tail -20 has to hold "dump complete".
   - restic: restic -r REPO --password-file PASSWORDFILE check
4. Restore one file into a test folder and compare it, in one command, never over the real one. Take a file that seldom changes. PATH is written as the list shows it, mostly without the first slash.
   - tar: mkdir -p ~/Beeko/restore-test && tar -xzf FILE -C ~/Beeko/restore-test PATH && cmp /PATH ~/Beeko/restore-test/PATH && echo the same
   - restic: restic -r REPO --password-file PASSWORDFILE restore latest --target ~/Beeko/restore-test --include /PATH && cmp /PATH ~/Beeko/restore-test/PATH && echo the same
   If they differ, look at the dates. A file that changed after the backup is no fault. Then take another one.
5. Remove only the test folder: rm -r ~/Beeko/restore-test

Good to know
- The list of an archive proves nothing: one that was cut off still shows its names. Only the test and a restored file count.
- A dump that is whole can still hold too little. For a full proof it has to be restored into an empty database. Say that you did not do this.
- Never ask for a password in the chat. That of a backup lies in a file on the server, and the command names that file.
- A copy on the same disk does not help when the disk dies. Say so when all of them lie there.

Answer
First sentence: "Your backups work" or what is wrong. Then age and size of the newest, which file you restored and that it was the same, and what you could not test. Offer once to look by yourself every week.
