// Wicket alerts, voice questions and keyboard helpers.
const $ = id => document.getElementById(id);
const matchId = new URLSearchParams(location.search).get('match') || 'demo';
const session = () => { try { return JSON.parse(sessionStorage.getItem('kb-session')); } catch { return null; } };

// The skip link must not change the address, because the hash picks the page.
$('skip').addEventListener('click', e => { e.preventDefault(); $('content').focus(); });

// ---- Wicket alerts ----
const flag = `kb-alerts-${matchId}`;
const button = $('alerts'), status = $('alerts-status');
const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const iPhone = /iPad|iPhone|iPod/.test(navigator.userAgent);
let on = false;
const remember = value => { try { value ? localStorage.setItem(flag, '1') : localStorage.removeItem(flag); } catch {} };
const remembered = () => { try { return localStorage.getItem(flag) === '1'; } catch { return false; } };
function paint(value) {
  on = value;
  button.textContent = on ? 'Turn off wicket alerts' : 'Turn on wicket alerts';
}
const toBytes = key => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function send(body) {
  const res = await fetch(`/api/matches/${matchId}/push`, { method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session()?.token}` } });
  if (!res.ok) throw Error((await res.json()).error);
}
async function subscription(create) {
  const registration = await navigator.serviceWorker.ready;
  let sub = await registration.pushManager.getSubscription();
  if (!create) return sub;
  const { key } = await (await fetch('/api/push/key')).json();
  const applicationServerKey = toBytes(key);
  // A subscription made with an old server key can no longer receive anything.
  const used = sub?.options.applicationServerKey;
  if (used && String(new Uint8Array(used)) !== String(applicationServerKey)) { await sub.unsubscribe(); sub = null; }
  return sub ?? registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
}
async function toggle() {
  if (!supported) {
    status.textContent = iPhone ? 'On iPhone, add this site to your Home Screen, open it from there, then turn on alerts.'
      : 'This browser does not support notifications.';
    return;
  }
  if (!session()) return $('login-open').click();
  button.disabled = true;
  try {
    if (on) {
      const sub = await subscription(false);
      if (sub) await send({ enabled: false, endpoint: sub.endpoint });
      remember(false); paint(false);
      status.textContent = 'Wicket alerts are off for this match.';
    } else {
      if (await Notification.requestPermission() !== 'granted') {
        status.textContent = 'Notifications are blocked. Allow them in your browser settings.';
      } else {
        await send({ subscription: (await subscription(true)).toJSON() });
        remember(true); paint(true);
        status.textContent = 'Wicket alerts are on for this match.';
      }
    }
  } catch (error) {
    status.textContent = error.message || 'Could not change alerts. Try again.';
  }
  button.disabled = false;
}
button.addEventListener('click', toggle);
// Logging out on a shared phone stops its alerts.
$('logout').addEventListener('click', async () => {
  try { Object.keys(localStorage).filter(k => k.startsWith('kb-alerts-')).forEach(k => localStorage.removeItem(k)); } catch {}
  paint(false);
  status.textContent = '';
  if (supported) try { await (await subscription(false))?.unsubscribe(); } catch {}
});
paint(false);
if (supported && remembered() && Notification.permission === 'granted') {
  subscription(false).then(async sub => {
    if (!sub) return remember(false);
    paint(true);
    // Saves it again in case the server lost its data.
    if (session()) await send({ subscription: sub.toJSON() });
  }).catch(() => {});
}

// ---- Voice "Ask the match" ----
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const mic = $('mic'), voice = $('voice-status');
const hush = () => window.speechSynthesis?.cancel();
if (!Recognition) {
  voice.textContent = 'Voice questions are not supported in this browser. You can type instead.';
} else {
  mic.hidden = false;
  let listening = null, spoken = null;
  const idle = () => { listening = null; mic.textContent = 'Speak'; };
  mic.addEventListener('click', () => {
    if (listening) return listening.stop();
    hush();
    // iPhones only speak later if speech was first started by a tap.
    window.speechSynthesis?.speak(new SpeechSynthesisUtterance(''));
    const recognition = new Recognition();
    recognition.lang = 'en-IN';
    // Some browsers report a phrase several times as it grows, so ask only once, at the end.
    let heard = '';
    recognition.onresult = e => { heard = e.results[e.results.length - 1][0].transcript.trim().slice(0, 500); };
    recognition.onerror = e => {
      voice.textContent = e.error === 'not-allowed' || e.error === 'service-not-allowed'
        ? 'Microphone access is blocked. Allow it in your browser settings.'
        : e.error === 'no-speech' ? 'Nothing heard. Tap Speak and try again.'
        : 'Voice input failed. You can type instead.';
    };
    recognition.onend = () => {
      idle();
      if (!heard) {
        if (voice.textContent === 'Listening…') voice.textContent = '';
        return;
      }
      $('question').value = spoken = heard;
      voice.textContent = `Heard: ${heard}`;
      heard = '';
      $('ask-form').requestSubmit();
    };
    try {
      recognition.start();
      listening = recognition;
      mic.textContent = 'Stop';
      voice.textContent = 'Listening…';
    } catch { voice.textContent = 'Voice input failed. You can type instead.'; idle(); }
  });
  // Only questions asked by voice are read back.
  document.addEventListener('answered', ({ detail }) => {
    if (detail.question !== spoken || !window.speechSynthesis) return;
    spoken = null;
    const words = new SpeechSynthesisUtterance(detail.answer);
    words.lang = 'en-IN';
    hush();
    window.speechSynthesis.speak(words);
  });
  $('tabs').addEventListener('click', () => {
    if (listening) { listening.onresult = listening.onend = null; listening.abort(); idle(); voice.textContent = ''; }
    hush();
  });
}
