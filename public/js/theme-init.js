/* Dijalankan sebelum stylesheet selesai dicat untuk menghindari flash. */
(function () {
  try {
    var saved = localStorage.getItem('pp_theme');
    var theme =
      saved === 'dark' || saved === 'light'
        ? saved
        : window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light';
    document.documentElement.setAttribute('data-theme', theme);
    var themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.content = theme === 'dark' ? '#191d21' : '#f2eee8';
  } catch (error) {
    document.documentElement.setAttribute('data-theme', 'light');
  }
})();
