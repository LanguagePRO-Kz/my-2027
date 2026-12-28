// Ставит тему до первой отрисовки, чтобы экран не мигал чужим цветом.
try { document.documentElement.dataset.theme = localStorage.getItem('my2027-look') || 'light'; } catch { /* хранилище закрыто */ }
