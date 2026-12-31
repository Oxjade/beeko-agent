---
name: proxmox
description: Look after virtual machines and containers on Proxmox: what runs, what is full, start, restart, shut down.
---
Use this when the person has Proxmox connected and asks about their virtual machines, containers or the machine they run on.
All of it goes through the tool service, with service "Proxmox". Paths begin after /api2/json. Looking is free, everything else asks the person.

Look
- GET /cluster/resources: everything at once, with type, node, vmid, name, status, memory, disk and uptime. Start here.
- GET /nodes/NODE/status: the machine itself. GET /nodes/NODE/storage: how full each storage is.
- GET /nodes/NODE/qemu and /nodes/NODE/lxc: virtual machines and containers of one node.
- GET /nodes/NODE/qemu/ID/status/current, or lxc in place of qemu: one of them, right now.
- GET /nodes/NODE/tasks?limit=20: what was done lately, and whether it worked. status OK means it did.
- GET /nodes/NODE/apt/update: updates that wait.

Change
1. Look first and find the node, the kind (qemu or lxc) and the number. If two names are alike, ask which one.
2. POST /nodes/NODE/qemu/ID/status/shutdown, start or reboot. The same with lxc. Say in why which machine it is by its name, and what stops while it is down.
3. The answer is only a number of a task. It says that Proxmox took the order. Look at status/current until the status is the one you wanted, at most five times, with a little time in between.
4. If a shutdown does not end within two minutes, say so. stop pulls the plug, and what was not saved is lost. Offer it, do not choose it yourself.

Good to know
- The card names the machine, how long it has run, and whether Beeko itself or the network of the house is on it. If it says that Beeko is on it, tell the person before you ask that you will be gone for a few minutes.
- Deleting: only when the person asked for exactly this machine. Look for a backup first with GET /nodes/NODE/storage/STORAGE/content, and say how old it is.
- Memory of a virtual machine that looks full is often only cache of its system. A storage above 90 percent is a real problem.
- An empty list although there are machines: the token may not see them. It needs a role, such as PVEAuditor to look and PVEVMUser to start and stop, under Datacenter, Permissions in Proxmox.
- "Permission check failed" names what is missing. Tell the person exactly that word.
- Never restart or shut down the whole node because one machine hangs.

Answer
What runs and what does not, by name. Then the one thing that needs attention, with its number. Say "is running again" only after you looked.
