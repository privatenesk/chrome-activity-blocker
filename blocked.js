const params = new URLSearchParams(location.search);
const from = params.get("from");
const target = document.getElementById("from-url");

if (from) {
  target.textContent = from;
} else {
  target.textContent = "Die ursprüngliche Adresse wurde nicht übergeben.";
}
