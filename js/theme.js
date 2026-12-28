// Ставит тему до первой отрисовки, чтобы экран не мигал чужим цветом.
try { document.documentElement.dataset.theme = localStorage.getItem('my2027-theme') || 'red'; } catch { /* хранилище закрыто */ }
