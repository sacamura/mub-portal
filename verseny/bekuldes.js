/* ============================================================================
   Máriás versenykezelő – mobil eredménybeküldés hálózati rétege

   A játékos a telefonján megnyitja a cédulán lévő QR-kódot, beírja a pénzt,
   és elküldi. A beküldés a weblap Firebase-projektjének egy külön gyűjteményébe
   (verseny_bekuld) kerül, ahonnan a szervező programja átveszi.

   A Firebase-t csak akkor töltjük be, amikor tényleg kell – így a program
   internet nélkül, fájlból is hibátlanul indul.
   ========================================================================== */
(function (global) {
  'use strict';

  /* A beküldések a verseny_torzs gyűjteménybe kerülnek (ez engedélyezett a
     Firestore szabályokban), „bekuld-" azonosító-előtaggal – így nem keverednek
     a törzslistával (az a „lista" dokumentumban van). */
  var GY = 'verseny_torzs';
  var BEKULD_ELOTAG = 'bekuld-';

  /* A weblap saját (nyilvános) Firebase-konfigurációja – ugyanaz, mint az index.html-ben. */
  var CONFIG = {
    apiKey: 'AIzaSyCIZwZB-O-uFyp19zOpMnCk8nwp_hLIKDc',
    authDomain: 'mub-versenyek.firebaseapp.com',
    projectId: 'mub-versenyek',
    storageBucket: 'mub-versenyek.firebasestorage.app',
    messagingSenderId: '93113038120',
    appId: '1:93113038120:web:c9b3f8189c7a46cd5e0c1d'
  };

  var SDK = [
    'https://www.gstatic.com/firebasejs/8.10.1/firebase-app.js',
    'https://www.gstatic.com/firebasejs/8.10.1/firebase-firestore.js',
    'https://www.gstatic.com/firebasejs/8.10.1/firebase-auth.js'
  ];
  var JATEKOSOK = 'players';          /* a weblap játékos-adatbázisa */

  var db = null, allapot = 'nincs';

  function sdkBetolt(cb) {
    if (global.firebase && global.firebase.firestore) return cb(null);
    if (typeof document === 'undefined' || !document.head || !document.head.appendChild) return cb(new Error('nincs böngésző'));
    var i = 0;
    (function kov() {
      if (i >= SDK.length) return cb(null);
      var s = document.createElement('script');
      s.src = SDK[i++];
      s.onload = kov;
      s.onerror = function () { allapot = 'nincs net'; cb(new Error('nincs net')); };
      document.head.appendChild(s);
    })();
  }

  function keszul(cb) {
    if (db) return cb(null, db);
    if (typeof global.navigator !== 'undefined' && global.navigator.onLine === false) {
      allapot = 'nincs net';
      return cb(new Error('nincs net'));
    }
    sdkBetolt(function (h) {
      if (h) { allapot = 'nincs net'; return cb(h); }
      try {
        if (!global.firebase.apps || !global.firebase.apps.length) global.firebase.initializeApp(CONFIG);
        db = global.firebase.firestore();
        allapot = 'kész';
        cb(null, db);
      } catch (e) { allapot = 'hiba'; cb(e); }
    });
  }

  var Bekuldes = {
    gyujtemeny: GY,

    /* Egy gyűjtemény olvasása (a weblap adataihoz: versenyek, jelentkezések). */
    olvas: function (gyujtemeny, cb, max) {
      keszul(function (h, db2) {
        if (h) return cb(h, []);
        db2.collection(String(gyujtemeny)).limit(max || 400).get()
          .then(function (snap) {
            var ki = [];
            snap.forEach(function (d) { var x = d.data() || {}; x.id = d.id; ki.push(x); });
            cb(null, ki);
          })
          .catch(function (e) { cb(e, []); });
      });
    },
    config: CONFIG,
    allapot: function () { return allapot; },

    /* egy beküldés: { e, kor, asztal, kodok, penzek, nev } */
    kuld: function (bekuld, cb) {
      keszul(function (h, db2) {
        if (h) return cb(h);
        bekuld.ts = Date.now();
        var docId = BEKULD_ELOTAG + String(bekuld.e || '') + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
        db2.collection(GY).doc(docId).set(bekuld)
          .then(function () { cb(null, docId); })
          .catch(function (e) { cb(e); });
      });
    },

    /* a szervezőnek: az adott versenyhez érkezett beküldések (idő szerint, a szűrő
       csak egy mezőre szól, hogy ne kelljen összetett indexet beállítani) */
    listaz: function (esemenyId, cb) {
      keszul(function (h, db2) {
        if (h) return cb(h);
        db2.collection(GY).limit(400).get()
          .then(function (snap) {
            var ki = [];
            snap.forEach(function (d) {
              if (String(d.id).indexOf(BEKULD_ELOTAG) !== 0) return;   /* a törzslista kimarad */
              var x = d.data() || {};
              if (String(x.e || '') !== String(esemenyId)) return;
              x.id = d.id;
              ki.push(x);
            });
            ki.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
            cb(null, ki.slice(0, 50));
          })
          .catch(function (e) { cb(e); });
      });
    },

    /* ---- élő állás a weblapra (verseny_elo) ----
       Egy dokumentum / verseny: mindig felülírja, tehát mindig a legutóbbi állás látszik. */
    eloMent: function (azonosito, csomag, cb) {
      keszul(function (h, db2) {
        if (h) return cb(h);
        csomag.ts = Date.now();
        db2.collection('verseny_elo').doc(String(azonosito)).set(csomag)
          .then(function () { cb(null); })
          .catch(function (e) { cb(e); });
      });
    },
    /* ---- verseny-archívum (minden lezárt/mentett verseny) ---- */
    archivMent: function (csomag, cb) {
      keszul(function (h, db2) {
        if (h) return cb(h);
        var id = String(csomag.esemeny || csomag.esemenyId || 'verseny') + '-' + Date.now();
        csomag.ts = Date.now();
        db2.collection('verseny_archiv').doc(id).set(csomag)
          .then(function () { cb(null, id); })
          .catch(function (e) { cb(e); });
      });
    },
    archivLista: function (cb) {
      keszul(function (h, db2) {
        if (h) return cb(h);
        db2.collection('verseny_archiv').limit(100).get()
          .then(function (snap) {
            var ki = [];
            snap.forEach(function (d) {
              var x = d.data() || {};
              ki.push({
                id: d.id, esemeny: x.esemeny || '', nev: x.nev || '', hely: x.hely || '',
                datum: x.datum || '', korDb: x.korDb || 0, jatekDb: x.jatekDb || 0,
                teszt: !!x.teszt, lezarva: !!x.lezarva, ts: x.ts || 0
              });
            });
            ki.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
            cb(null, ki);
          })
          .catch(function (e) { cb(e); });
      });
    },
    archivOlvas: function (id, cb) {
      keszul(function (h, db2) {
        if (h) return cb(h);
        db2.collection('verseny_archiv').doc(String(id)).get()
          .then(function (d) { cb(null, d && d.exists ? d.data() : null); })
          .catch(function (e) { cb(e); });
      });
    },

    /* ---- törzslista a felhőben (versenyektől független) ---- */
    torzsMent: function (sorok, cb) {
      keszul(function (h, db2) {
        if (h) return cb(h);
        db2.collection('verseny_torzs').doc('lista').set({ sorok: sorok || [], ts: Date.now() })
          .then(function () { cb(null); })
          .catch(function (e) { cb(e); });
      });
    },
    torzsOlvas: function (cb) {
      keszul(function (h, db2) {
        if (h) return cb(h);
        db2.collection('verseny_torzs').doc('lista').get()
          .then(function (d) { cb(null, d && d.exists ? (d.data() || {}) : null); })
          .catch(function (e) { cb(e); });
      });
    },

    /* Teljes állapot mentése a felhőbe – a weblap Firebase-ében, külön gyűjteményben.
       Ez nem igényel semmilyen beállítást: ugyanaz a projekt, mint a weblapé. */
    mentesMent: function (azonosito, csomag, cb) {
      keszul(function (h, db2) {
        if (h) return cb(h);
        csomag.ts = Date.now();
        db2.collection('verseny_mentes').doc(String(azonosito)).set(csomag)
          .then(function () { cb(null); })
          .catch(function (e) { cb(e); });
      });
    },
    /* A felhőben mentett versenyek listája (név, dátum, mikor mentve). */
    mentesekLista: function (cb) {
      keszul(function (h, db2) {
        if (h) return cb(h);
        db2.collection('verseny_mentes').limit(50).get()
          .then(function (snap) {
            var ki = [];
            snap.forEach(function (d) {
              var x = d.data() || {};
              ki.push({ id: d.id, nev: x.nev || '', datum: x.datum || '', ts: x.ts || 0 });
            });
            ki.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
            cb(null, ki);
          })
          .catch(function (e) { cb(e); });
      });
    },
    mentesOlvas: function (azonosito, cb) {
      keszul(function (h, db2) {
        if (h) return cb(h);
        db2.collection('verseny_mentes').doc(String(azonosito)).get()
          .then(function (d) { cb(null, d && d.exists ? d.data() : null); })
          .catch(function (e) { cb(e); });
      });
    },
    eloOlvas: function (azonosito, cb) {
      keszul(function (h, db2) {
        if (h) return cb(h);
        db2.collection('verseny_elo').doc(String(azonosito)).get()
          .then(function (d) { cb(null, d && d.exists ? d.data() : null); })
          .catch(function (e) { cb(e); });
      });
    },

    /* ---- a weblap játékos-adatbázisa (players) ----
       Ugyanaz a Firebase-projekt, mint a weblapé. Mivel a program ugyanarról a
       címről (mub.sk) töltődik be, a weblapon bejelentkezett admin munkamenete
       itt is érvényes – ezért tud írni a játékosok közé. */
    bejelentkezve: function (cb) {
      keszul(function (h) {
        if (h) return cb(null);
        try {
          var a = global.firebase.auth();
          if (a.currentUser) return cb(a.currentUser.email || '(bejelentkezve)');
          /* az állapot lehet, hogy még töltődik – egyszer megvárjuk */
          var valaszolt = false;
          var lejart = global.setTimeout(function () { if (!valaszolt) { valaszolt = true; cb(null); } }, 2500);
          a.onAuthStateChanged(function (u) {
            if (valaszolt) return;
            valaszolt = true;
            try { global.clearTimeout(lejart); } catch (e) { }
            cb(u ? (u.email || '(bejelentkezve)') : null);
          });
        } catch (e) { cb(null); }
      });
    },

    jatekosok: function (cb) {
      keszul(function (h, db2) {
        if (h) return cb(h);
        db2.collection(JATEKOSOK).get()
          .then(function (snap) {
            var ki = [];
            snap.forEach(function (d) {
              var x = d.data() || {};
              ki.push({ code: d.id, name: String(x.name || ''), nfcCode: String(x.nfcCode || '') });
            });
            cb(null, ki);
          })
          .catch(function (e) { cb(e); });
      });
    },

    jatekosMent: function (kod, nev, kartya, cb) {
      keszul(function (h, db2) {
        if (h) return cb(h);
        db2.collection(JATEKOSOK).doc(String(kod)).set({ name: nev || '', nfcCode: kartya || '' }, { merge: true })
          .then(function () { cb(null); })
          .catch(function (e) { cb(e); });
      });
    },

    jatekosTorol: function (kod, cb) {
      keszul(function (h, db2) {
        if (h) return cb(h);
        db2.collection(JATEKOSOK).doc(String(kod)).delete().then(function () { cb(null); }).catch(function (e) { cb(e); });
      });
    },

    /* a beküldés törlése, ha a szervező elveti vagy már feldolgozta */
    torol: function (id, cb) {
      keszul(function (h, db2) {
        if (h) return cb(h);
        db2.collection(GY).doc(String(id)).delete().then(function () { cb(null); }).catch(function (e) { cb(e); });
      });
    }
  };

  global.BEKULDES = Bekuldes;
  if (typeof module !== 'undefined' && module.exports) module.exports = Bekuldes;

})(typeof window !== 'undefined' ? window : globalThis);
