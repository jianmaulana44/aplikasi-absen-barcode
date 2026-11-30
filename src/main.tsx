import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

const isEmbeddedIframe = (() => {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
})();

async function clearStaleServiceWorkers() {
  try {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((registration) => registration.unregister()));
    }
    if ('caches' in window) {
      const cacheKeys = await caches.keys();
      await Promise.all(cacheKeys.map((key) => caches.delete(key)));
    }
  } catch {
    // Ignore storage cleanup restrictions in sandboxed frames
  }
}

if (isEmbeddedIframe) {
  void clearStaleServiceWorkers();
} else {
  registerSW({
    immediate: true,
    onRegisterError(err) {
      console.error('PWA service worker registration error:', err);
    },
  });
}

window.addEventListener('vite:preloadError', () => {
  window.location.reload();
});

const rootEl = document.getElementById('root');
let appMounted = false;

function showBootstrapFallback(message: string) {
  if (appMounted || !rootEl) return;
  rootEl.innerHTML = '';

  const wrapper = document.createElement('div');
  wrapper.className = 'min-h-screen bg-slate-50 flex items-center justify-center p-6';

  const card = document.createElement('div');
  card.className = 'max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-4';

  const title = document.createElement('h1');
  title.className = 'text-base font-bold text-slate-900';
  title.textContent = 'Gagal Memuat Aplikasi';

  const desc = document.createElement('p');
  desc.className = 'text-sm text-slate-600 break-words';
  desc.textContent = message;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'px-4 py-2.5 rounded-xl bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 cursor-pointer';
  btn.textContent = 'Muat Ulang Halaman';
  btn.addEventListener('click', async () => {
    await clearStaleServiceWorkers();
    window.location.reload();
  });

  card.append(title, desc, btn);
  wrapper.append(card);
  rootEl.append(wrapper);
}

window.addEventListener('error', (event) => {
  if (!appMounted) {
    showBootstrapFallback(event.message || 'Terjadi kesalahan saat inisialisasi halaman.');
  }
});

window.addEventListener('unhandledrejection', (event) => {
  if (!appMounted) {
    const reason = event.reason instanceof Error ? event.reason.message : String(event.reason || 'Permintaan gagal dimuat.');
    showBootstrapFallback(reason);
  }
});

try {
  if (!rootEl) {
    throw new Error('Elemen root aplikasi tidak ditemukan.');
  }
  createRoot(rootEl).render(<App />);
  appMounted = true;
} catch (err) {
  const message = err instanceof Error ? err.message : 'Gagal menjalankan aplikasi.';
  showBootstrapFallback(message);
}

