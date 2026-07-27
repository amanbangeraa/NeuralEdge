#pragma once

// API & Web Server Configuration
#define HTTP_PORT              80

// Must hold a full raw uint8 RGB face tensor: 96 * 96 * 3 = 27648 B.
#define SDK_RUN_BODY_MAX_BYTES (32 * 1024)
