(function initGhostSpeakTheme() {
  try {
    var stored = window.localStorage.getItem('ghostspeak-theme');
    var root = document.documentElement;
    if (stored === 'light') {
      root.classList.remove('dark');
      root.style.colorScheme = 'light';
    } else {
      root.classList.add('dark');
      root.style.colorScheme = 'dark';
    }
  } catch (_) {
    document.documentElement.classList.add('dark');
    document.documentElement.style.colorScheme = 'dark';
  }
})();
