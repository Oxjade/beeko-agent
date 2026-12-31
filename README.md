# Beeko

**Beeko watches what you run, and tells you when something breaks. Say yes, and it fixes it.**

A backup that failed for a month. A website that has been down since the night. A disk that filled up. Things you run break without a word, and you find out when you need them. Beeko looks every five minutes and tells you on your phone.

- **One screen:** "Everything works." or "2 things need you.", with one button for each.
- **No AI needed,** no account and no key. The checks are plain code on your own server.
- **Your websites too:** type an address, and Beeko tells you when it stops working and when it works again.
- **Nothing changes without your yes.** The card shows the exact command.

## Try it

You need a machine with Linux that stays on: a rented server (a VPS), a home server, a mini PC, a Raspberry Pi or your own PC. It needs [Node.js](https://nodejs.org) 22.18 or newer and [Git](https://git-scm.com).

```bash
git clone https://github.com/Oxjade/beeko-agent beeko
cd beeko
npm install
npm start
```

At home, press Enter and scan the QR code with your phone in the same network. On a rented server, type `npm run pair` in a second terminal: it shows how to open Beeko on your own PC at once, without a domain. To keep it running, read [Install it](#install-it).

What it cannot do: warn you when the machine it runs on is dead or has no internet, because then nobody is left to send anything. It looks every five minutes and speaks about a website only when it is still down at the next look, so a message can take ten minutes. A phone rings with the app closed only over HTTPS.

## More, when you want it

With an AI that you choose, you can also talk to Beeko: DeepSeek, any service that works like OpenAI, or Ollama, a free program that runs an AI on your own server. If you use a service, you pay it yourself, with your own key. Mail, calendar, the web, memory and other machines wait under Settings, "Show everything". All of it is described below.

Your chats, settings and keys stay on your server. What leaves it is what the AI service needs to answer you, the look at the websites you named, the web pages and network tests you ask for, and what you let it send to the services you connect. When you ask for the weather, or give your morning brief a town, the name of the town and its place on the map go to Open-Meteo (open-meteo.com).

**Where it stands.** The part that runs on your server (the hub) and the app do everything described below that is not marked as planned, and their tests pass, with simulated services in the place of the AI and everything you can connect. The app opens in your phone's browser. So far Beeko is tested only on Linux. Nobody has tried it on a rented VPS or with a real phone. The apps for Android and iPhone come later.

## What it can do

Write what you need in your own words. On your phone, under Connections, you choose what Beeko may use besides your server. You can take it back at any time.

### On the web

- **Search:** "Compare the three cheapest VPS with 4 GB of memory, with the source of each price." It reads the pages, compares them and names where each fact comes from. You choose the search once: DuckDuckGo without an account, a key from Brave, or your own SearXNG.
- **Websites:** "Open the contact form of my provider and ask for a second IP address." It clicks and types in a browser on your server. Before a form is sent, a card shows you what is in it. The server needs about 2 GB of memory. Some sites refuse every browser on a rented server.
- **Signing in and files:** "Sign in at my provider and get me the bill for November." You type the password yourself, on your phone, and your AI never gets it. A file from a site arrives in the chat. Before Beeko hands one in, it asks each time.

### Mail, calendar and other apps

- **Mail:** "What matters in my mail today? Tell Lena that Friday works." It reads, sorts and writes answers, and sends only what you have read. For Gmail, iCloud, Fastmail and any mailbox with IMAP, with an app password. Not yet for Outlook.
- **Calendar, contacts and cloud files:** "When am I free on Thursday? Put lunch with Lena there." For iCloud, Nextcloud, Fastmail and others that speak CalDAV, CardDAV or WebDAV. Not yet for Google or Outlook.
- **Other apps:** "Save these points as a new page in our wiki." Any service that speaks MCP, the open standard for agents. You see what each of its tools does and choose which ones Beeko may use. Notion, GitHub, Linear and Sentry are on the list, but nobody has tried them with a real account yet.

### By itself

- **It writes first:** "Every morning at eight, tell me what matters today." It looks after what you have connected, and writes when something matters. At most three messages a day, and alarms on top. Most of it is done without the AI.
- **Standing orders:** "When nginx fails, restart it and tell me." You approve an order once, with exactly what it may do. After that the program holds Beeko to it, not the AI. For services, disks and certificates it watches the server that Beeko runs on, not your other machines yet.
- **Helpers and skills:** "Look into these five backup programs. Which one fits my server?" Up to six helpers work on it, three at a time, and you see each one. After a job Beeko can keep how it was done, once you have read it and said yes. It can also take over memory and skills from OpenClaw, text by text, but not its daily notes.
- **Schedules:** check something every hour or every day and write only when it is wrong, remind you at a time, or watch a page or file and tell you when it changes.
- **Ringing:** "Install the updates, and ring me when you need my yes." Your phone rings while the app is closed. In the browser this needs HTTPS. It is not tried on a real phone yet.
- **Memory:** keep what you tell it in files you can read and edit, and look things up in old chats.
- **Long jobs:** make a plan, work through many steps, stop when you say stop, and tell you what it is not sure of after a restart.

### Servers and home lab

- **Your server:** disk, memory, load, uptime, failed services, containers, waiting updates and certificates that expire soon. Test the network, run a command, restart a service.
- **Files:** find them by name, type or date, read them, send them to your phone, write and change text files.
- **All your machines:** "Restart the wiki on the server at home." Servers, home server and PC in one chat. Each machine has its own rules and checks your yes itself.
- **The line at home:** "Why is the internet at home so slow since yesterday?" A machine at home measures the line, so Beeko can say since when it is slow and where the fault probably is. This needs some days of measuring. Every 30 seconds it only looks whether 1.1.1.1 or 8.8.8.8 answers, which costs almost nothing. The test of the speed is off until you turn it on for that machine in the app: up to 25 MB from speed.cloudflare.com every 3 hours, which can be 6 GB a month.
- **Your home lab:** "Which containers use the most memory? Restart the one that hangs." For Proxmox, Portainer, Pi-hole 6 or newer, AdGuard Home and Uptime Kuma. Beeko shows how they are, and changes something only after your yes. Uptime Kuma can only be read.
- **Programs on a PC with a screen:** open an app, take a picture of the screen.
- **Clicking and typing there:** "Turn on dark mode in the text editor." On a PC with Linux: the one Beeko runs on, or one that you added as a machine. You watch the window on your phone and can stop it at any moment. It works with X11 and with GNOME on Wayland, where the phone shows the steps without a picture. Other desktops with Wayland are not tried.

### Other people

- **Texts:** "Tell Mia that I am ten minutes late." Beeko writes the text, your own app opens with it, and you send it. With a number at Twilio, which you pay, Beeko also sends it by itself after your yes.
- **Calls:** "Call the restaurant and ask for a table outside on Friday." With the same number, a domain with HTTPS and a server with 2 GB of memory, in English. The card shows whom it calls, why, and what it may agree to. You read along and can take over or hang up. Beeko always says first that no person is speaking. It does not call numbers in Canada yet, and no mobile phones in the United States, because the law there wants their consent first. In those cases you call from your own phone.
- **What your phone lends:** its place, a picture from its camera, one contact or a few days of its calendar. The phone asks you each time. Only for the calendar can you allow it for always, and then only while the app is open. A contact and the calendar need the app for Android or iPhone, which comes later: a browser cannot lend them.

### Compared with Claude Duet and OpenClaw

| | Beeko | Claude Duet | OpenClaw |
|---|---|---|---|
| Price | Free | Part of a paid plan | Free |
| Bring your own AI keys | Yes, any AI or your own model | No, only Anthropic’s AI | Yes, any AI or your own model |
| Search the web | Yes | Yes | Yes |
| Fill in forms on websites | Yes | Yes | Yes |
| Mail | Yes, not Outlook | Yes | Yes |
| Calendar | Yes, not Google or Outlook | Yes | With additions |
| Other apps | Through MCP | A ready list | Through MCP |
| Writes first, morning brief | Yes | Yes | Yes |
| Standing orders | Yes | Not mentioned | Yes |
| Looks after a server | Yes, made for it | Not mentioned | With commands |
| Lights and heating | Later | Not mentioned | With additions |
| Several machines in one chat | Yes | Its own and a Mac | Yes |
| Uses programs on a PC | Linux | Mac | Mac, Windows, Linux |
| Texts and calls to other people | Yes, calls in English | No | With additions |
| Where it runs | Your server | Their cloud | Your machine |

A yes for Beeko means that our tests did it from the screen of the phone to the result, with simulated services. We read the pages and documents of the other two in December 2026 and did not try them. Claude Duet is available in 153 countries, but not in the EU, the UK and Switzerland.

Claude Duet has more apps ready to connect and can buy things for you. OpenClaw also answers in more than twenty chat apps and has a shop for skills. Beeko has none of that.

### What it cannot do

- Pay for anything.
- Work with Outlook, Google Calendar or Google Drive.
- Click and type in programs on Windows or on a Mac. This is built, but switched off until somebody has tried it there.
- Answer in WhatsApp, Telegram or another chat app. It has an app of its own.
- Make pictures or videos.

## The app

- **Chat:** answers come in while they are written, with each step Beeko takes and the plan of a longer job. Stop ends it at any moment.
- **Cards:** when Beeko needs your yes, a card shows exactly what would happen. What cannot be undone has to be held down. If you say no, you can say why.
- **Files** arrive in the chat, and you can open or share them there.
- **Talking**, in the browser over HTTPS: say it, and Beeko answers out loud. In the apps for Android and iPhone this is planned. Tap to interrupt. Cards are answered on the screen, a spoken yes does nothing. Before the first time the app tells you who turns your voice into words.
- **Beeko's own voice:** on a server with two cores or more, the answers can be read in a voice that is made there. You choose it in Settings, and your server downloads about 140 MB. No voice service gets the text. On any other server the voice of your phone speaks.
- **Connections, schedules, memory, skills, phones and settings** each have a page. What you change on one phone shows on the others, and most things can be undone.
- **Offline:** when your server cannot be reached, the app says so, keeps what you write and sends it later.
- **Try the demo** on the welcome screen opens a made-up server. It asks no AI service, and nothing you write there leaves the phone.

A browser gives a page the microphone and the camera only over HTTPS. Beeko has HTTPS behind your own domain or with Tailscale Serve. Without it, in a local network or a plain VPN, you cannot dictate in the browser or scan the QR code inside the app.
Ringing while the app is closed needs HTTPS too. On an iPhone, add the page to the home screen first. The app for Android comes later. It is made to ring without HTTPS, but it needs a service that wakes apps: Google's, which most phones have, or an app such as [ntfy](https://ntfy.sh). Not tried on a phone yet.

## When it asks first

Beeko asks on your phone before it runs a command, reads a folder for the first time, changes a file of yours, opens an app, or takes a picture of the screen.
It asks before it uses a website for the first time, and before it sends anything there.
It asks before it moves mail or changes your calendar.
Every mail, text and call that Beeko sends or makes itself has to be held down, each time, with all of it on the card.

You can allow something once, and harmless things always. Commands that can delete files, send something or change the server ask every single time, except for what you approved in a standing order. "Always allow" on a file covers its whole folder: Beeko may then read, send and open what is in it.

It can look for files by name without asking, so the AI service sees the names it finds.

Some things it refuses even if you say yes: hidden folders such as `.ssh`, key files, browser profiles, `/etc`, `/root`, `/var` except the logs, and other users' home folders. A command you allow can still reach them, so the card shows the exact command and warns you.

On a server it reads files in its own folder and in places such as `/srv`, `/opt`, `/mnt` and `/media`, where the rights of its user allow it, and it changes files only in its own folder, `/mnt` and `/media`.

Text from web pages, files and commands is never treated as your words. After reading such text Beeko asks more often, and what you always allowed for commands and apps does not count for the rest of that job. The same holds after Beeko told you by itself about something from outside, such as a new mail, until you ask for the thing in your own words or allow it again.

## Install it

You need Linux with systemd or Docker, SSH access and `sudo`: a VPS, a home server, a mini PC, a NAS or a Raspberry Pi. Your own PC with Linux or a Mac works too. Do not run this version on Windows: the safety rules for it come later. Without Docker you also need [Node.js](https://nodejs.org) 22.18 or newer and [Git](https://git-scm.com). Install Node.js for the whole system, not with nvm in your home folder: the service cannot read it there.

You get Beeko with `git clone`, and every command after that runs in the folder you cloned.

**On Linux with systemd.** Clone and build as your normal user. Nothing from npm runs as root.

```bash
git clone https://github.com/Oxjade/beeko-agent beeko
cd beeko
npm ci
npm run build
```

Then install the service with one of the three ways to reach it below.

The command also prepares the browser that Beeko uses for websites. It lists the packages first, 59 MB on a new Ubuntu 24.04, and `--no-browser` leaves them out. The browser itself, another 120 MB, comes when you press "Install the browser" on your phone. To prepare it later, run `sudo beeko browser`.

**With Docker.** Clone the project in the same way, without the two npm commands. Write the setting for your way into the file `.env` next to `compose.yaml`, then run `docker compose up -d`. In a container, Beeko sees only the container: its own disk, processes and files. To look after the whole server, install it with systemd. If you limit the memory of the container, leave at least 1 GB: Beeko's own voice needs 700 MB free, and with less the phone speaks instead.

With Docker the browser is a container of its own. Write `COMPOSE_PROFILES=browser` into `.env` to have it.

**On your own PC.** Clone the project, then run `npm install` and `npm start` in its folder. The QR code appears in the terminal, and phone and PC must be in the same network. Beeko runs until you close the terminal or press Ctrl+C.

### Remote access

Choose one way. The command shows everything it will do and asks once. With `--dry-run` it only shows it. Do not open port 4747 to the internet.

| Way | With systemd | With Docker, in `.env` |
|---|---|---|
| Your own domain, with HTTPS | `sudo sh server/install.sh --url https://beeko.example.com` | `BEEKO_URL=https://beeko.example.com` |
| A private network: Tailscale, WireGuard or OpenVPN | `sudo sh server/install.sh --address 100.101.102.103` | `BEEKO_ADDRESS=100.101.102.103` |
| At home, in the local network | `sudo sh server/install.sh` | `BEEKO_ADDRESS=192.168.1.20` |

With your own domain, Beeko listens only on 127.0.0.1, and a reverse proxy on the same server brings the requests to it. For Caddy, add this to `/etc/caddy/Caddyfile`. It gets the certificate by itself:

```
beeko.example.com {
  reverse_proxy 127.0.0.1:4747
}
```

For nginx, put this into the `server` block that has your certificate:

```nginx
location / {
  proxy_pass http://127.0.0.1:4747;
  proxy_http_version 1.1;
  proxy_set_header Host $http_host;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```

### Connect your phone

1. Print a pairing code with `sudo beeko pair`. With Docker: `docker compose exec beeko beeko pair`. On a PC, press Enter in the terminal where Beeko runs.
2. Scan the QR code with your phone's camera. The app opens in the browser, so there is nothing to install.
3. That is all. The first screen shows how your server is, and you can add your websites.
4. To talk to Beeko, choose an AI in Settings: DeepSeek, an AI on your own server, or another service. DeepSeek keys come from [platform.deepseek.com](https://platform.deepseek.com/api_keys). Then write what you need.

**An AI on your own server:** choose "Self-hosted" and enter the name of a model you have downloaded with [Ollama](https://ollama.com). It costs nothing and needs no key, but the server needs about 16 GB of memory. Some small models can only talk and cannot do jobs. Beeko notices this, and Settings then says so. Without a graphics card, turn off "Think longer" in Settings: a small model can otherwise think for minutes before it does anything. We tried it on a server with four cores, 15 GB of memory and no graphics card: `qwen3.5:9b` did whole jobs there, each in a few minutes. Smaller models often took the wrong tool or a wrong number, so read what they say with care.

### What Beeko may change

The service runs as the user `beeko`, without root rights, and sudo does not work for it. You name what else it may do: `sudo sh server/install.sh --may "restart nginx.service, start certbot.service, update, reboot"`. This replaces the whole list, and `--may ""` takes everything back. It needs polkit 0.106 or newer. Your phone still asks every time, except for what you approved in a standing order.

### Add another machine

One Beeko can look after several machines: a second server, a home server, a PC. Each of them calls your server, so no port is opened there. Each keeps its own rules and checks your yes itself. It counts only from the installed Beeko app, not from a browser, until you allow that there.

The installed app comes later. Until then every phone uses the browser, so a machine that you add can only be looked at. To let Beeko change things there, type `sudo beeko join --may change` and `sudo beeko join --browser yes` on that machine. This needs HTTPS, a domain, and a phone with a fingerprint, face or PIN. Read below what it means first.

1. On your phone, open Connections and choose "Add a machine". It shows a line that works once and for 10 minutes.
2. Get Beeko on the other machine as above: clone it, then `npm ci` and `npm run build`.
3. Type the line there. On a PC without the service, run `npm run join` and then `npm start`.

At first Beeko only sees how that machine is doing, and it opens no files. What it may do is chosen on that machine, and nowhere else:

| Command there | What it does |
|---|---|
| `sudo beeko join --look /srv,/var/log` | Beeko may read the files in these folders |
| `sudo beeko join --may change` | Beeko may change things there, each one after your yes |
| `sudo beeko join --may look` | It only looks again |
| `sudo beeko join --browser yes` | It takes a yes from a browser too. `--browser no` takes that back |
| `sudo beeko trust` | Lets a phone approve things there by its code, when no phone that this machine knows can let it in |
| `sudo beeko trust --remove` | Takes a phone off by its code, and ends what it always allowed. Services stay connected until you disconnect them |
| `sudo beeko join --leave` | The machine belongs to nobody any more. What was always allowed there and the services connected there end |

The code of a phone stands on a page of its own in the app: open Settings and tap "This phone's code" at the top. Nothing from your server stands on that page. A code anywhere else does not count, also not one in the list of Settings or in a notification.

The app shows the text that the machine wrote and signs exactly that. The machine's own name comes first, and the name you gave it stands behind it in quotes. Each file that Beeko writes there, and each change to one, stands on a card of its own. When the machine recognises such a file in a command that starts it, the whole file stands on that card too. For a command, "Always allow" is offered only when it looks, changes nothing and starts no file by its path. What your server adds to a card stands under "Your server says", and so does a problem that it reports on the page of the machine.

What your server can do there without a yes:

- See how the machine and its services are, the files in the folders you named, and, once it may change things, the names of files elsewhere
- Test the internet connection, which loads some data, and turn the test of the speed on or off
- Do what you allowed for always
- Give the machine another name, and stop what Beeko does there
- Take away a service or something you allowed for always
- Let the machine go. Then the program of Beeko there ends, and so does everything you allowed for always and connected there. What you typed on the machine stays, only other phones have to be let in again after a new join

Why not from a browser: there the page comes from your server. Whoever takes over your server could change that page and say yes in your place. The installed app brings its own page, so this does not work there. A page on the home screen of your phone still comes from your server, so it counts as a browser. The apps for Android and iPhone come later.

If you allow a browser, the machine takes one yes at a time from it, and only with your fingerprint, face or PIN. This needs HTTPS and a domain. A browser cannot allow something for always, use the programs on the screen, let in another phone or add a service there.

What stays open:

- In a browser that you allowed, whoever controls your server could show you one thing and have you confirm another, or show you the code of another phone. Allow a browser only when you are sure of your server
- A command can start a file that its card does not show: one that Beeko did not write, one that somebody changed afterwards, or one that it starts in another way, for example with `make`, `npm` or after `cd`
- In a program on the screen that you allowed there, Beeko may click and type for 10 minutes, and also save files. It asks again before it sends, deletes or closes without saving
- Whoever controls your server sees what you let Beeko look at there
- A machine that you added with SSH has no Beeko that checks a yes

The line that adds a machine comes from the page that shows it. After you typed it, the machine names the phones that can approve things there. If you made the line in a browser and the machine names "The phone that added this machine, with the app", that page was changed. Then type `sudo beeko join --leave` there, and check your server.

Where nothing can be installed, use SSH: give the address of the machine and compare its fingerprint. Beeko then runs commands there with your yes, as the account you name.

### Update and remove

- Update, in the folder you cloned: `git pull && npm ci && npm run build && sudo sh server/install.sh`. Your settings stay. With Docker: `git pull`, then `docker compose up -d --build`.
- Remove: `sudo sh server/install.sh --uninstall`. It keeps your data. Add `--with-data` to delete that too.

## Your files

Everything Beeko knows is in `.beeko` in the home folder of its user: `/var/lib/beeko/.beeko` for the service, `~/.beeko` on a PC, and the volume `beeko-data` with Docker. Only that user and root can read it. To back Beeko up, copy this folder, and protect the copy like a password: your keys are in it. You can leave out its folder `voice`, which can be downloaded again.

| File | What is in it |
|---|---|
| `about-beeko.md` | Who Beeko is: its tone and house rules. Yours to edit. Its name is in Settings |
| `about-you.md` | How you like things done. Yours to edit |
| `memory.md` | Facts Beeko should keep in mind. Yours to edit |
| `notes/` | A short record of longer chats, one file for each day, and `forgotten.md` with what was taken out of memory |
| `skills/<name>/SKILL.md` | Your own instructions for a kind of job. Look in `hub/skills` for examples |
| `schedules.json` | Reminders, tasks and watches |
| `allowed.json` | What you chose "Always allow" for |
| `model.json` | The AI service, with its key |
| `settings.json`, `devices.json`, `seen.json` | Your choices, the connected phones, and when each was last here |
| `connections.json` | Mail, calendar and other services, with their passwords and keys |
| `services.json` | The services of your home lab, with their tokens and passwords |
| `search.json` | Which search you chose, with its key |
| `browser.json` | Which websites Beeko may use |
| `browser/` | On a PC, the browser and where you are signed in. For the service it is in `/var/lib/beeko-browser`, with Docker in a volume of its own |
| `itself.json` | What Beeko looks at by itself, the morning brief and the quiet hours |
| `machines.json` | The other machines |
| `arm.json`, `server-said.json`, `arm.lock` | On another machine: whom it believes and what it may do, what your server said about it, and an empty file that lets only one program at a time change this |
| `line.json`, `never.json` | Your number at Twilio with its key, and whom Beeko never calls or writes to |
| `call-ear/`, `call-sentences/` | What Beeko needs to hear and speak in calls, if you downloaded it |
| `push.json` | Which phones ring |
| `voice/` | Beeko's own voice, about 174 MB, if you downloaded it in Settings |
| `voice.json`, `voice-pace.json` | The voice you chose, and how quickly this server makes it |
| `beeko.db` | The chat and its search index |
| `beeko.lock` | Empty. While Beeko runs it keeps a second copy away from this folder |
| `control.sock` | The way in for the command `beeko` while Beeko runs |
| `outputs/` | Long results and pictures, removed after 7 days |
| `replaced/` | Copies of files Beeko changed, removed after 30 days |

Some of these appear only once there is something to put in them. Files that Beeko makes for you go to a normal folder, `Beeko` in the same home folder. If the program itself is in a folder of that name, they go to `Beeko-files` next to it. On Windows and most Macs, `beeko` and `Beeko` are the same name.

Edit the three Markdown files with any text editor. Beeko uses the new text from your next message on. A fact is one line, and the words in curly brackets bring it back when you mention them:

```
- 2026-12-24 Backups from 2024 and later stay in /srv/backup. {backup, disk}
```

A skill is advice for the AI and never gives permission. Read one before you add it, as you would with a program.

## Useful commands

| Command | What it does |
|---|---|
| `sudo beeko pair` | Prints a pairing code and waits for the phone |
| `sudo beeko phones` | Lists the paired phones |
| `sudo beeko remove <id>` | Cuts a phone off, at once |
| `sudo beeko status` | Says whether Beeko runs and how phones reach it |
| `sudo beeko browser` | Prepares the server for the browser |
| `sudo beeko pair --machine` | Prints the line that adds another machine |
| `journalctl -u beeko` | Shows the log of the service |
| `npm run prompt` | Prints exactly what Beeko tells the AI service at the start of a chat. For the service: `sudo beeko prompt` |
| `npm run build` | Builds the app into `app/dist`. `npm start` does it by itself when something changed |
| `npm run site` | Builds the website into `site/dist` |

With Docker, put `docker compose exec beeko` in front of `beeko` instead of `sudo`. On a PC with Linux or Mac, use `npm run pair`, `npm run phones`, `npm run remove -- <id>` and `npm run status`.

The settings of the service are in `/etc/beeko.env`. With Docker they are in `.env`.

| Setting | Default | |
|---|---|---|
| `BEEKO_PORT` | `4747` | Port to listen on |
| `BEEKO_URL` | not set | Your domain, as `https://beeko.example.com`. Beeko then listens on 127.0.0.1 behind a reverse proxy |
| `BEEKO_ADDRESS` | not set | Address in a VPN or private network. A public one is refused |
| `BEEKO_LISTEN` | not set | More addresses to listen on, with commas between them, for a proxy on another machine |
| `BEEKO_PROXY` | this server | Addresses of the reverse proxy, when it runs on another machine |
| `BEEKO_HOME` | `~/.beeko` | Where data is kept |
| `BEEKO_NAME` | host name | What the app calls this server |

## Tests

```bash
npm test                              # the hub, the app and the words of the website, without a browser
node --test hub/test/story.test.js    # one file
npm run test:app                      # the app in a real browser, against a real hub; needs Playwright, takes some minutes
node hub/test/browser.mjs cards       # one part of that; the parts are in hub/test/flows
node app/test/moves.mjs               # single moments of the movement, with a clock that stands still
```

The tests use simulated AI services, websites, mailboxes, calendars, homes and telephone companies, and temporary folders. They never touch your own files, the internet or a real AI account. `story.test.js` plays whole conversations and is the best place to see how the parts work together. `hub/test/flows/whole.mjs` does the same through the screen of the phone.

Not tried yet:

- A rented VPS with a real domain
- Tailscale, WireGuard and OpenVPN with a real phone
- Docker
- A real AI service, and Ollama
- Mac, a NAS and the Raspberry Pi
- The app in the browser of a real phone
- A real search service and real websites
- A real mailbox at Gmail, iCloud or Fastmail
- A real calendar at iCloud, Nextcloud or Fastmail
- A real service with MCP
- Taking over from a real OpenClaw
- A standing order that repairs something on a real server
- A second machine in another network
- Measuring a real line at home for some days
- A real Proxmox, Portainer, Pi-hole, AdGuard Home or Uptime Kuma
- A real PC with a person at the screen
- A real number at Twilio, a real text and a real call
- Ringing on a real phone, and the services that wake it

For Mac and Windows only the shape of the commands and the reading of sample answers are tested.

## How it is built

Plain JavaScript, without a build step for the hub.

- `hub/src/start.js` starts and stops everything, `main.js` is the terminal around it, `cli.js` the command `beeko`, `server.js` connects phones and talks to them, `phones.js` checks what they send
- `hub/src/run.js` is the loop: ask the AI, run its tools, ask again until there is an answer
- `hub/src/allow.js` and `web.js` hold the safety rules. They are code, not instructions to the AI
- `hub/src/memory.js`, `tidy.js` and `schedule.js` remember, shorten long chats, and work on time
- `hub/src/tools/` holds what Beeko can do, `hub/skills/` how to do some jobs well
- `shared/` has the messages between hub and phone, and their encryption
- `app/src/` is the app: one page, built with esbuild. `main.js` lists every place in it, `hub.js` talks to the server, `device.js` is the only file that knows whether it runs in a browser or on a phone
- `server/` installs Beeko as a service or in a container, with examples for reverse proxies
- `site/` is the website, `look/` the drawings, movements and colours
- `brand.json` has the product name and code address

## Security, and its limits

- The QR code holds a one-time secret that lasts 10 minutes. It is never sent over the network.
- Everything after that is encrypted with a key that only that phone and the hub have.
- Keys and chats are not encrypted on disk.
- Without your own domain, the app in the browser is loaded over plain HTTP. Inside a VPN, the VPN protects it. In a local network, someone who can tamper with its traffic could change the page before it reaches your phone.
- Anyone who knows your domain can load the page of the app. Without a key from a pairing code they get no further.
- Beeko runs as its own user, without root rights. What it may restart or update stands in one file, `/etc/polkit-1/rules.d/50-beeko.rules`. Membership in the group `docker` is as strong as root.
- Someone who holds your unlocked phone can use Beeko and tap Allow. Remove a lost phone with `sudo beeko remove <id>`.
- What Beeko reads goes to the AI service you chose. Permission limits that. It does not prevent it.
- A hostile web page can still make an answer wrong, or try to talk you into tapping Allow. Read the exact text on the card.
- Following a link tells that site a little: which link, and when.
- A command you allow can do anything Beeko's user can do.
- The browser runs as another user, and a program of Beeko checks each address it opens. A website still sees what you let Beeko type there.
- The passwords for mail, calendar and other services are in Beeko's data folder and are not encrypted there. Use app passwords, which you can take back.
- Another machine changes something only with a yes that a phone has signed which it knows. That counts only from the installed Beeko app, until you allow a browser there. What your server can do there without a yes, and what stays open, is under [Add another machine](#add-another-machine).
- Twilio hears the calls and reads the texts that go through your number there.
- Nobody outside the project has reviewed this design yet.

## Licences

Beeko is open source under the MIT licence, see [LICENSE](LICENSE).

The parts by other people keep their own licences, and the short clips of Beeko's voice in `app/src/voices` come with the text beside them. They are all in `PARTS.txt`, and in the app under Settings, "Parts by other people". After a package has changed, `node scripts/notices.mjs` writes that file again.
