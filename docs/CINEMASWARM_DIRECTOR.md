# CinemaSwarm Director beta
Static route /cinema/. Existing /create/ remains the short browser renderer. The long-form route creates deterministic shot skeletons, exports a prompt for ChatGPT Work, imports JSON and tracks local rights approvals. No external API is called. Local assembly requires downloaded clips, Python 3.9+, FFmpeg/FFprobe and libx264. No cloud GPU execution, automatic generation, lip sync, dialogue synthesis, or provider quota discovery is implemented here.
## Smoke tests
1. Open /cinema/, keep 20 minutes / 8 seconds / 33 clips per day: expect 150 shots and 5 estimated quota days.
2. Build shot skeleton, change duration or file: approval resets; imported projects also reset approvals. Save and restore local project, export JSON.
3. Generate two 3-second test clips using FFmpeg testsrc with and without audio. Use a project with two approved 3-second shots and run assembler; FFprobe should report ~6 seconds, 1280x720 and audio. Reject missing, unapproved, short or outside-folder files.
4. Verify home, /free-ai-video/, /create/, /studio/ and Windows downloads continue to function.
Free credits are estimates, not an entitlement; provider terms and watermark rights must be checked. No billing is enabled by this patch.
