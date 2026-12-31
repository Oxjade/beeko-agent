---
name: slow-internet
description: Find out why the internet at home or the network of the server is slow or down, since when, and what to do.
---
Use this when the person says the network, the internet, downloads or websites are slow or not working.
Do not use it for one service or one website that is broken while everything else works.

Steps
1. With "since", "yesterday", "again" or "every evening" in the question, begin with the past: check_internet with days, 2 for yesterday, 7 for "lately", up to 30. It was measured every 30 seconds, so do not guess what you can read there.
2. Then call check_internet once without days. It is one test that takes about 20 seconds. Do not run it more than twice.
3. If it says that it can only measure the line of the data centre, it tells nothing about the home. When the tool lets you choose a machine and one of them stands at home, ask that one. Else say so: "I can only measure the line of the data centre. Add a machine at home." Then ask what the person sees, and stop here.
   If the machine at home is offline, that is a finding too: say since when, and that either the line at home is down or that machine is off.
4. Read the test in this order and stop at the first line that fits:
   - The gateway does not answer, and nothing outside does: the fault is between this machine and the router. Try a cable, move closer, or turn Wi-Fi off and on.
   - The gateway answers, but nothing outside does: the provider or the connection of the router is down. A restart of the router may help. By hand: unplug it for 30 seconds, plug it in again, wait 3 minutes.
   - With a smart plug or Home Assistant see the skill restart-router.
   - Names cannot be found, but addresses answer: the name service (DNS) is broken. Suggest another DNS server.
   - The gateway answers slowly (over 30 ms): it is the local network, not the provider. With Wi-Fi, also when its signal is weak.
   - Names are found slowly (over 500 ms): it is the DNS server. Suggest another one.
   - The gateway is quick, but outside is slow: it is the provider, or something is using the whole line.
5. If the line is slow but healthy, call computer_status and look at the busiest programs. Backups, updates and downloads are common causes. Do not close anything yourself.

Measured and guessed
The past comes in three parts: Measured, Guess, Not known. Keep them apart in your answer too. Give measured things as facts with their time. Begin a guess with "probably" and say which number it comes from. Never turn "behind the router" into "it is your provider": it can also be somebody at home who uses the whole line.

Answer
In this shape: since when and how much slower, with two numbers ("since Wednesday 18:20 it is 12 instead of 94 Mbit/s"). Then what it probably is, and why you think so. Then the one thing to try first. If the past shows nothing unusual, say that, and that the device or its way to the router is the next place to look.

Good to know
- It measures the machine that runs it, not the phone.
- Under 5 Mbit/s feels slow for video, and 25 or more is fine for most homes.
- For the provider: the times and numbers of the slow days are worth more than one test. Offer them as a short list.
- Never say it is fixed unless a second test shows it.
