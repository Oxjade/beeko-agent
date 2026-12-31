---
name: searxng
description: Set up a free web search of your own on this server, SearXNG in Docker, so that Beeko can search without a key.
os: linux
---
Use this for "set up SearXNG", "I want to search for free", "set up your own search".

Steps
1. Call computer_status and look at its line about containers.
   - It lists containers, or says that there are none: go on.
   - You may not look at Docker, or it is not there: stop. Say that SearXNG needs Docker, and that the guide shows how to allow it. DuckDuckGo works without it and without a key, under Connections, Search.
2. Look whether it is there already: docker ps -a --filter name=beeko-searxng
   - It runs: go on with step 6. It is stopped: docker start beeko-searxng, then step 6.
3. Say in one sentence what comes now: one more container, which only this server can reach. Ask with ask_person whether you should.
4. Write the file ~/searxng/settings.yml with write_file. Put 40 random letters and numbers in place of RANDOM.
use_default_settings: true
server:
  secret_key: "RANDOM"
  limiter: false
search:
  formats:
    - html
    - json
5. Start it. The 127.0.0.1 before the port is what keeps strangers out, so never leave it away:
   docker run -d --name beeko-searxng --restart unless-stopped -p 127.0.0.1:8888:8080 -v ~/searxng:/etc/searxng searxng/searxng:latest
   Is port 8888 taken? Take 8889 or 8890 instead, and use that number below.
6. Wait 10 seconds and check it: curl -s "http://127.0.0.1:8888/search?q=weather&format=json" | head -c 300
   - It begins with {"query": it works.
   - 403 Forbidden: json is missing in the settings. Look at the file, then docker restart beeko-searxng.
   - No answer: read docker logs --tail 30 beeko-searxng. When it may not read its settings, run chmod 755 ~/searxng and chmod 644 ~/searxng/settings.yml, then docker restart beeko-searxng. Anything else: say what is wrong.
7. The person chooses it, not you. Tell them the address, http://127.0.0.1:8888, and then:
   - No search was chosen so far: call search_web with what they wanted to know. A card asks, they tap "Your own SearXNG" and then "Check and save". On the ports 8888 to 8890 it is found without its address.
   - Another one is in use: they change it under Connections, Search.

Good to know
- It asks Google, Bing and others and puts their answers together. These see the address of this server and the words, not the person.
- When it finds nothing for a while, one of them has stopped answering. That passes by itself.
- To remove it: docker rm -f beeko-searxng, and the folder ~/searxng. Ask first.
