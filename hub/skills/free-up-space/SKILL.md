---
name: free-up-space
description: Find out what fills the disk and free up space safely.
---
Use this for "disk full", "what fills the disk", "clean up the server".

Steps
1. Call computer_status and note the free space of each disk. More than 20 percent free is healthy: say so and ask if they still want to go on.
2. Look for the usual reasons. These only look:
   - On a server, in this order:
     Containers, only when the status shows some: docker system df
     The system log: journalctl --disk-usage
     The biggest folders, explained as "Measure the size of the folders": du -x --max-depth=1 -m /
     Then the same for the biggest one. "Permission denied" for some folders is normal, and so is an error at the end because of it.
     Big files: find_files with sort biggest and that folder.
   - On a PC:
     find_files with sort biggest and folder ~/Downloads, then with sort biggest and type video.
     The biggest folders, on a Mac: du -d 1 -m ~ and on Linux: du --max-depth=1 -m ~
     On a Mac some folders say "Operation not permitted". That is normal.
3. Show the person at most 5 findings with their sizes, biggest first. Say what each one is, and whether it is safe to remove.
4. Delete nothing without a clear choice. For what they choose:
   - Old images: docker image prune -a -f and build cache: docker builder prune -f. Both only remove what no container uses, and it can be downloaded or built again. Never add --volumes.
   - The system log and old packages need root, so give the person the command: sudo journalctl --vacuum-size=500M and sudo apt autoremove --purge
   - Files on a PC go to the trash. Mac: mv -n 'FILE' ~/.Trash/ Linux: gio trash 'FILE' Windows: open the folder with open_item, and let the person delete them.
   - Files on a server have no trash, and rm is for good. Name every file with its full path, say that it cannot be undone, and let the person decide.
   Use single quotes, exactly as shown. If a name holds a quote mark, a dollar sign or a backtick, do not put it in a command. Tell the person where it lies.
   Never use * or a whole folder.
5. Call computer_status again and say how much is free now. What is in the trash counts only after it is emptied. Leave that to the person.

Never touch: databases, volumes of containers, backups, system folders, Library, AppData, photo libraries, mail, or files changed in the last 7 days.
