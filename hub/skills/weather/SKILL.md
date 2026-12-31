---
name: weather
description: Weather now and for the next days, for any place.
sites: api.open-meteo.com, geocoding-api.open-meteo.com
---
Use this for weather, temperature, rain, wind, and questions like "do I need an umbrella?".
Do not use it for official storm or flood warnings. Say that you cannot see those.

Steps
1. Find the place. Use the one in the message. If there is none, use the home town in your saved facts, or call recall with "home, city, town". If you still do not know, ask, and save the answer with remember.
2. Get the coordinates with read_page (put the place in the address, with + for spaces):
   https://geocoding-api.open-meteo.com/v1/search?name=PLACE&count=3
   Use the first result. If the first two are in different countries and the person was not clear, ask which one.
3. Get the weather with read_page:
   https://api.open-meteo.com/v1/forecast?latitude=LAT&longitude=LON&current=temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=3
   If the person uses Fahrenheit, add &temperature_unit=fahrenheit&wind_speed_unit=mph

What weather_code means
0 clear. 1 or 2 some cloud. 3 cloudy. 45 or 48 fog. 51 to 57 drizzle. 61 to 67 rain. 71 to 77 snow. 80 to 82 showers. 85 or 86 snow showers. 95 to 99 thunderstorm.

Answer
One or two sentences: what it is like now, what changes today, and whether to take a coat or umbrella. Round the numbers. Name the place, so a wrong guess is easy to spot.

If it goes wrong
- No "results" in step 2: the place was not found. Try the nearest big town, or ask.
- If the page cannot be read, say you could not get the weather. Do not guess it from the season.
