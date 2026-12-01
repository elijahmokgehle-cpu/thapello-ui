try {
  const preference = localStorage.getItem("thapello-theme");
  const theme = preference === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
} catch {
  document.documentElement.dataset.theme = "dark";
}
