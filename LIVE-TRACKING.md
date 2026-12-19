# Train tracking on Windows

1. Start Docker Desktop. For an upgrade, copy the contents of Mumbway-Track3 into your existing project folder. Keep the existing .env file, project folder name and database volumes. For a fresh install, copy .env.example to .env.
2. Set RAILRADAR_API_KEY in the root .env file for provider reports. Keep it on the server. CARTO_API_KEY is optional for the alternate basemap.
3. Run Start-Track3.bat. After startup, open http://localhost:8080 and press Ctrl+F5.
4. In Trains & Routes, choose Live Tracking on a train card. Alternatively, use Train Status, enter five digits and click Check train status.

The map opens for routes with mapped stops. Tap a station for details or use Fit route to reset the view. The train marker uses available provider coordinates, stop reports or a labelled estimate. The route connects known points and can differ from the exact track. Street maps require internet access. A local rail diagram is available if the tiles fail.

The age in the header measures time since the server retrieved the report. Check the provider timestamp below the report when available. Automatic checks use the shared two-minute cache and can consume your monthly quota (default local cap 400). Choose Pause to conserve requests. Checks pause when the tab is hidden or offline and stop for completed, cancelled, stale, unavailable or sample reports. Use Refresh to retry. If the provider is unavailable, a saved report or sample timetable may appear. Sample timetables do not supply live positions.

## Moving train icon

Keep automatic updates enabled. For a running service with a mapped position and usable speed or arrival timing, the pin moves every animation frame along the mapped route. Zoom in for detail. The route and position between reports are estimates. The pin stops at the next halt or after 150 seconds from the report anchor. Fresh reports correct the estimate. Pause returns the map to the report position. The two-minute server cache is unchanged. No additional API calls are made per animation frame.

## Last halt and onboard GPS

The default red train icon stays on the last reported halt. The card displays observed arrival and departure in IST when supplied. If the halt is known without actual times, the timetable is never substituted for an observation. Select Show estimated movement instead when available to enable the animation described above.

The green train shows a consenting passenger's rounded phone location. Open the same train on two devices. On the device aboard that service, choose I’m onboard · Share GPS and allow location access. Other viewers do not need to share. Any signed-in viewer of that train, including demo guests, can see the latest rounded point. Use only with trusted participants. Do not expose this demo publicly. The Compose frontend listens on localhost. For phone testing use a trusted HTTPS reverse proxy with WebSocket upgrades and forwarded original Host including any port, or a secure local development connection.

The browser sends new fixes at most once per four seconds. Rounding to three decimal places occurs before transmission. The server checks freshness, accuracy and proximity to the selected route. These checks cannot verify which train someone boarded. A shared Redis cache stores only the most recent accepted point per train, with a 30-second expiry. Closing the map, hiding the page, stopping sharing or reaching 30 minutes ends sharing. A lost connection may leave the last point visible until expiry. Redis is included in Docker Compose. Standalone backend users should set ONBOARD_REDIS_URL if Redis is not on localhost port 6379.

## Book by voice

Choose Home → Book by voice → Tap to speak. Allow microphone access, speak an English request, then check or edit the transcript. Try “Virar to Dadar” or “Two first class return tickets from Andheri to Churchgate”. Review journey opens the normal demo payment screen. Check the route, travel class, passenger count and fare before approving. No real ticket is issued. If browser voice recognition is unavailable, type the request. The browser speech service may process audio remotely.

Optional AI assistance sends only the request text to Gemini when you choose Review with Gemini. Set GEMINI_API_KEY and GEMINI_MODEL in the root .env and rebuild with Start-Track3.bat to enable that option. Basic booking needs neither key.
