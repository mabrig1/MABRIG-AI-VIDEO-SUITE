# SocialRx web pilot

A browser-native port of the local Python starter for the VStudio static Cloudflare Worker site. 100 logical roles, 16 workflow-enabled roles, three staged workflows; parallel execution within stages. Demo mode uses deterministic templates, not AI. Optional OpenRouter BYOK sends the supplied brief and prior outputs directly to the provider; no embedded or stored API key. Model availability, CORS and charges depend on provider. Client data remains in localStorage on this device, not an authenticated shared workspace. No automated posting or media generation. Use existing /social/ and /studio/ for those workflows. Production next steps: authentication, per-tenant database, secure server-side AI proxy with quotas, job queue, integrations and real media generation.

Tests: node --test test/socialrx.test.js
