// What a person can ask for, and how that compares with two other agents. The build writes both into the front page.
// One line for one ability: a line can leave alone, and the README says the same (site/test/words.test.js).

/** say: a sentence as a person would write it. gets: what happens then, and what it needs. */
export const abilities = [
  { id: 'search', name: 'Search the web', say: 'Compare the three cheapest VPS with 4 GB of memory, with the source of each price.', gets: 'It reads the pages, compares them and names where each fact comes from.' },
  { id: 'browser', name: 'Use websites', say: 'Open the contact form of my provider and ask for a second IP address.', gets: 'It clicks and types in a browser on your server. Before a form is sent, a card shows you what is in it.' },
  { id: 'signin', name: 'Sign in, fetch files', say: 'Sign in at my provider and get me the bill for November.', gets: 'You type the password yourself, on your phone. Your AI never gets it.' },
  { id: 'mail', name: 'Read and answer mail', say: 'What matters in my mail today? Tell Lena that Friday works.', gets: 'It reads, sorts and writes answers. It sends only what you have read. For Gmail, iCloud, Fastmail and your own mail server, not yet for Outlook.' },
  { id: 'calendar', name: 'Keep your calendar', say: 'When am I free on Thursday? Put lunch with Lena there.', gets: 'Calendar, contacts and cloud files, from iCloud, Nextcloud, Fastmail and others. Not yet from Google or Outlook.' },
  { id: 'apps', name: 'Work with other apps', say: 'Save these points as a new page in our wiki.', gets: 'Connect any service that speaks MCP, the open standard for agents. You choose which of its tools {{name}} may use.' },
  { id: 'itself', name: 'Write to you first', say: 'Every morning at eight, tell me what matters today.', gets: 'It looks after what you have connected and writes when something matters. At most three messages a day, and alarms on top.' },
  { id: 'orders', name: 'Follow standing orders', say: 'When nginx fails, restart it and tell me.', gets: 'You approve an order once. After that the program holds {{name}} to it, not the AI.' },
  { id: 'helpers', name: 'Split big jobs, and learn', say: 'Look into these five backup programs. Which one fits my server?', gets: 'Up to six helpers work on it, and you see each one. {{name}} can keep how a job was done, once you have read it and said yes.' },
  { id: 'machines', name: 'Look after all your machines', say: 'Why is the internet at home so slow since yesterday?', gets: 'Servers, home server and PC in one chat. Each machine has its own rules and checks your yes itself.' },
  { id: 'homelab', name: 'Run your home lab', say: 'Which containers use the most memory? Restart the one that hangs.', gets: 'Proxmox, Portainer, Pi-hole, AdGuard Home and Uptime Kuma: {{name}} shows how they are, and changes something only after your yes.' },
  { id: 'screen', name: 'Use programs on a PC', say: 'Turn on dark mode in the text editor.', gets: 'It clicks and types on the PC that it runs on, or on one that has joined. You watch the window on your phone and can stop it at any moment. On Linux only so far.' },
  { id: 'people', name: 'Write and call for you', say: 'Call the restaurant and ask for a table outside on Friday.', gets: 'It writes a text, and you send it from your own phone. With a number at Twilio, {{name}} sends texts and calls by itself, in English and after your yes. It always says that no person is speaking. It does not call Canada, or mobile phones in the United States.' },
  { id: 'ring', name: 'Ring when it needs you', say: 'Install the updates, and ring me when you need my yes.', gets: 'Put the phone away while it works. In the browser of your phone, ringing needs HTTPS.' },
];

/** What is compared, then {{name}}, Claude Duet and OpenClaw. An id names the ability that the line depends on. */
export const compared = [
  { id: 'price', what: 'Price', is: ['Free', 'Part of a paid plan', 'Free'] },
  { id: 'ai', what: 'Bring your own AI keys', is: ['Yes, any AI or your own model', 'No, only Anthropic’s AI', 'Yes, any AI or your own model'] },
  { id: 'search', what: 'Search the web', is: ['Yes', 'Yes', 'Yes'] },
  { id: 'browser', what: 'Fill in forms on websites', is: ['Yes', 'Yes', 'Yes'] },
  { id: 'mail', what: 'Mail', is: ['Yes, not Outlook', 'Yes', 'Yes'] },
  { id: 'calendar', what: 'Calendar', is: ['Yes, not Google or Outlook', 'Yes', 'With additions'] },
  { id: 'apps', what: 'Other apps', is: ['Through MCP', 'A ready list', 'Through MCP'] },
  { id: 'itself', what: 'Writes first, morning brief', is: ['Yes', 'Yes', 'Yes'] },
  { id: 'orders', what: 'Standing orders', is: ['Yes', 'Not mentioned', 'Yes'] },
  { id: 'server', what: 'Looks after a server', is: ['Yes, made for it', 'Not mentioned', 'With commands'] },
  { id: 'home', what: 'Lights and heating', is: ['Later', 'Not mentioned', 'With additions'] },
  { id: 'machines', what: 'Several machines in one chat', is: ['Yes', 'Its own and a Mac', 'Yes'] },
  { id: 'screen', what: 'Uses programs on a PC', is: ['Linux', 'Mac', 'Mac, Windows, Linux'] },
  { id: 'people', what: 'Texts and calls to other people', is: ['Yes, calls in English', 'No', 'With additions'] },
  { id: 'data', what: 'Where it runs', is: ['Your server', 'Their cloud', 'Your machine'] },
];

export const abilitiesHtml = () => `<ul class="asks">
${abilities.map(({ name, say, gets }) => `    <li><h3>${name}</h3><p class="say">“${say}”</p><p>${gets}</p></li>`).join('\n')}
  </ul>`;

export const comparedHtml = () => `<table>
    <thead><tr><td></td><th scope="col">{{name}}</th><th scope="col">Claude Duet</th><th scope="col">OpenClaw</th></tr></thead>
    <tbody>
${compared.map(({ what, is }) => `      <tr><th scope="row">${what}</th>${is.map((text) => `<td>${text}</td>`).join('')}</tr>`).join('\n')}
    </tbody>
  </table>`;
