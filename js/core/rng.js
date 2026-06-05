(function () {
  "use strict";

  const NW = window.NodeWars;

  function hashSeed(str) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    return h >>> 0;
  }

  function makeRng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function rngFrom(seed, salt) {
    return makeRng(hashSeed(String(seed) + ":" + String(salt)));
  }

  function rnd(rng, a, b) {
    return a + rng() * (b - a);
  }

  function rndInt(rng, a, b) {
    return Math.floor(rnd(rng, a, b + 1));
  }

  NW.hashSeed = hashSeed;
  NW.makeRng = makeRng;
  NW.rngFrom = rngFrom;
  NW.rnd = rnd;
  NW.rndInt = rndInt;
})();
