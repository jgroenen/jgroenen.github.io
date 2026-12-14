import EasterEgg from './modules/EasterEgg.mjs';
import initEvents from './modules/events.mjs';
import plakLaptopklep from './modules/laptopklep.mjs';

initEvents();
var laptopklep = plakLaptopklep();

var imageElement = document.getElementsByClassName("profile-image")[0];
// Het scherm van de laptop in de kop (niet het canvas van de laptopklep)
var canvasElement = document.querySelector(".computer canvas.screen");
if (canvasElement) {
    var accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
    var easterEgg = new EasterEgg(canvasElement, [accent, '#061569']);
    imageElement.addEventListener('click', function () {
        document.getElementsByClassName("banner-image")[0].style.display = "none";
        document.getElementById("easterEgg").style.display = "block";
        if (easterEgg.isRunning()) return;
        var ctx = canvasElement.getContext("2d");
        ctx.fillStyle = accent;
        ctx.fillRect(0, 0, canvasElement.width, canvasElement.height);
        easterEgg.start();
        // Het algoritme ook op de achtergrond, als oude tv
        laptopklep.then(function (klep) { klep.toonBron(canvasElement); });
    });
}

// De achtergrond als screensaver op volledig scherm; een klik, tik of toets sluit hem
var volledigScherm = document.querySelector(".volledig-scherm");
if (volledigScherm && document.fullscreenEnabled) {
    volledigScherm.hidden = false;
    volledigScherm.addEventListener('click', function () {
        var klep = document.querySelector(".laptopklep");
        if (klep) klep.requestFullscreen().catch(function () {});
    });
    function sluit() {
        if (document.fullscreenElement) document.exitFullscreen();
    }
    document.addEventListener('fullscreenchange', function () {
        var klep = document.querySelector(".laptopklep");
        if (!klep) return;
        if (document.fullscreenElement === klep) {
            klep.addEventListener('click', sluit);
            document.addEventListener('keydown', sluit);
        } else {
            klep.removeEventListener('click', sluit);
            document.removeEventListener('keydown', sluit);
        }
    });
}
