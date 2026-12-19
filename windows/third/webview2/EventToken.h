/* Minimal EventToken.h shim for MinGW-w64 (Windows SDK header is not bundled).
 * Matches the Windows SDK definition used by MIDL-generated WebView2.h. */
#ifndef __eventtoken_h__
#define __eventtoken_h__

typedef struct EventRegistrationToken {
  __int64 value;
} EventRegistrationToken;

#endif /* __eventtoken_h__ */
