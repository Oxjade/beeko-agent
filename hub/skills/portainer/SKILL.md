---
name: portainer
description: Look after Docker containers through Portainer: what runs, what keeps falling over, start, stop, restart.
---
Use this when the person has Portainer connected and asks about containers or stacks on it.
All of it goes through the tool service, with service "Portainer". Paths begin after /api. Looking is free, everything else asks the person.

Look
- GET /endpoints: the machines that Portainer knows, with how many containers run. Status 1 is up, 2 is down. The Id is needed below as E.
- GET /endpoints/E/docker/containers/json?all=1: all containers, also the ones that stand still.
- GET /endpoints/E/docker/containers/NAME/json: one of them, with how often it started again, how it ended, and its health.
- GET /endpoints/E/docker/containers/NAME/stats?stream=false: its memory right now. Always with stream=false.
- GET /endpoints/E/docker/system/df: what images and volumes take up. GET /stacks: the stacks, 1 is active, 2 is not.

Why one keeps falling over
- OOMKilled true, or ExitCode 137: it had too little memory.
- ExitCode 1 or 2: its own error, mostly in its settings.
- ExitCode 0 and again and again: it ends by itself, so it has nothing to do or is meant to run once.
- running, but Health unhealthy: it runs and does not answer. A restart helps for a while.

Change
1. Look first and take the exact name.
2. POST /endpoints/E/docker/containers/NAME/restart, start or stop. For a stack: POST /stacks/ID/start?endpointId=E or /stop?endpointId=E
3. The answer is empty when it was taken. Look at the container again, and once more after half a minute, because one that falls over still runs in the first seconds.

Good to know
- The card says what needs the container, and whether it is Beeko itself or Portainer. Whoever stops one of those two cannot start it again from here. Offer a restart in place of a stop.
- Leave volumes, images and prune alone unless the person asks for exactly that. What is deleted there does not come back.
- What a container writes to its log cannot be read this way. If Beeko runs on the same machine, docker logs --tail 50 NAME shows it, and that asks the person.

Answer
What runs, what does not and since when, by name. With a cause only when a number above shows it, otherwise say that you do not know it yet.
