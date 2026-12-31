// Ordinary answers of an agent that looks after a server, to be cut into pieces for the voice. All of it is made up.
const english = `Everything on atlas is running, and nothing needs your attention right now.
Two services stopped last night, and I have already looked at why.
The backup finished at 02:10 without an error and took eleven minutes.
Your certificate for the mail server runs out in nine days.
The disk is 71 percent full, and the logs take most of it.
There are 18 updates waiting, and four of them close security holes.
The website was down for six minutes this morning because the database had to restart.
Memory is fine, but one container keeps using more than it should.
I restarted the mail server, and it has been answering normally for two minutes.
Nothing unusual happened on your server while you were away.
The slow part is the name server your provider gives you, not the line itself.
I found the file you wanted in the reports folder and sent it to your phone.
The photo library stopped because it ran out of memory.
Three people tried to log in as root last night, and all of them were refused.
Your home server has been running for 41 days without a restart.
The new version is installed, and all your services came back by themselves.
That command would delete the backups from last year, so I did not run it.
The processor is almost idle, and the disk has room for months.
The container needs more memory.
Your server restarted yesterday.
I renewed both certificates.
The database is running again.
Nothing else needs you today.
Every service is healthy again.
The certificate expires on Sunday.
Shall I restart it tonight?
I will tell you when it is done.
The firewall blocks everything else.
It has restarted fourteen times.
You have two updates waiting.
I have not changed anything yet.
Shall I install them tonight?
Should I give it one gigabyte?
Shall I clean them up?
Yes.
No.
Done.
All right.
It is done.
The backup ended without an error.
The largest folder is the Docker image store, which holds forty old images that no container uses any more, and removing them would give you back about sixty gigabytes.
The mail server refused the message because the address of your server is on a list of known senders of spam, and that list is wrong.
I looked at the logs of the last seven days and found the same error eleven times, always a few minutes after the backup begins.
The web server answers in eighty milliseconds from inside your network and in about four hundred milliseconds from the outside.
Your router forwards port 443 to the old machine, not to atlas.
If you want, I can move the photos to the second disk during the night and tell you in the morning how much space that gave back.
The program needs a newer version of Node than the one that comes with Debian, so I would install it from the official source.
I moved the old logs into one compressed file, which takes 300 megabytes instead of nine gigabytes.
The second disk has been getting slower for three weeks, and it reported two damaged sectors since Monday, so I would replace it soon.
You asked me on Tuesday to remind you about the domain, and it runs out tomorrow.
The script stops at line 42 because the folder does not exist.
I changed the address of the name server and tried it ten times, and every answer came in less than twenty milliseconds.
There is a newer version of the photo library, but it changes the database, so make a backup before you update.
The container for the photo library keeps restarting because it needs a gigabyte of memory and only gets half of that.
Somebody opened the login page of your router 200 times in the last hour from an address in your own network.
The job that copies your documents to the other house has not run since the power went out on Saturday evening.
I can write a small service that restarts the program when it stops and sends you a message when that happens more than three times in one hour.
The three largest files are a database dump from March, a video of 12 gigabytes and an old image of a virtual machine.
It took a little longer than usual tonight.
The report is in your chat.
I will not delete anything without asking you first.
Only the test server is still on the old version.
The connection to your phone was lost twice this afternoon, each time for less than a minute.
Your network drive is almost empty, so there is plenty of room for the photos of the last ten years.
The lights in the kitchen are off, the heating is at 19 degrees, and the front door has been closed since ten.
I would wait with this update until the weekend because it needs a restart of the whole server and somebody is using the website at the moment.
The error comes from a plugin that nobody has looked after since 2023.
You can remove it without losing any data.
There were no failed logins.
The next check is tomorrow at eight.
It uses about a third of the memory.
I stopped it.
Nobody remembers why the small program your brother wrote himself keeps rewriting the same four configuration files every single morning.
The old computer in the hall is still doing this and that would be the right job for the new one.
The time on the server was wrong by four minutes, and that is why the certificates looked too new to your browser.
Two of the six containers use the same port.
When I turn the old one off, the new one starts by itself and keeps all your settings.
The password in the configuration file is the one that came with the program, so please choose another one before you open it to the internet.`.split('\n');
const others = {
  de: ['Alles läuft, und nichts braucht gerade deine Aufmerksamkeit.', 'Die Festplatte ist zu 71 Prozent voll, und die Protokolle nehmen den meisten Platz ein.', 'Die Webseite war heute Morgen sechs Minuten lang nicht erreichbar, weil die Datenbank neu starten musste.', 'Der Container für die Fotos startet immer wieder neu, weil er ein Gigabyte Speicher braucht und nur die Hälfte davon bekommt.', 'Ich habe die alten Protokolle in eine einzige Datei gepackt und dadurch fast neun Gigabyte auf der ersten Festplatte frei gemacht.', 'Soll ich das heute Nacht machen?'],
  es: ['Todo funciona y nada necesita tu atención en este momento.', 'La página estuvo caída seis minutos esta mañana porque la base de datos tuvo que reiniciarse.', 'El disco está lleno al setenta por ciento, y los registros ocupan la mayor parte del espacio que queda.', 'He guardado los registros antiguos en un solo archivo y he liberado casi nueve gigabytes en el primer disco del servidor.'],
  fr: ['Tout fonctionne, et rien ne demande ton attention pour le moment.', 'Le site était en panne pendant six minutes ce matin parce que la base de données a dû redémarrer.', "J'ai rangé les anciens journaux dans un seul fichier et libéré presque neuf gigaoctets sur le premier disque du serveur."],
  ja: ['サーバーはすべて正常に動いています。', '昨夜、二つのサービスが止まりましたが、原因はもう調べてありますので、心配しないでください。', 'ウェブサイトは今朝六分間止まっていましたが、それはデータベースを再起動する必要があったからで、今はもう普通に動いています。'],
  ko: ['모든 서비스가 정상적으로 실행되고 있습니다.', '어젯밤에 두 개의 서비스가 멈췄지만, 이미 이유를 확인했고, 지금은 모두 다시 정상적으로 실행되고 있습니다.'],
};
/** A few hundred answers of one to three sentences: [language, text]. */
export const answers = [...english.map((one) => ['en', one]), ...english.flatMap((one, i) => [['en', `${one} ${english[(i * 7 + 3) % english.length]}`], ['en', `${english[(i * 5 + 34) % english.length]} ${one} ${english[(i * 11 + 9) % english.length]}`]]), ...Object.entries(others).flatMap(([lang, list]) => list.flatMap((one, i) => [[lang, one], [lang, `${one} ${list[(i + 1) % list.length]}`]]))];
