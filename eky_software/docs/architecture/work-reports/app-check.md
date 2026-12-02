# Työraporttien App Check

**Tila 17.11.2026.** App Check otetaan työraporttien suojaussuunnitelmaan.
Androidin jakelutapa on sovittu. Desktopin ensiversiossa käytetään
Google/Firebase-kirjautumista ja säilyvää istuntoa ilman omaa
laitetodistetta tai toimiston lukureitin App Check -vaatimusta.
Androidin provider-asetukset ja molempien asiakkaiden käytännön
toimivuus todennetaan ennen pilvikäyttöönottoa.
Tämä dokumentti täydentää [pilvisuunnitelmaa](cloud-relay.md) ja
[EKYn turvallisuusperiaatteita](../security-principles.md).

## Vastuu ja rajaus

Firebase Auth tunnistaa käyttäjän. EKYn palvelin tarkistaa hyväksytyn
UID:n, aktiivisen yritysjäsenyyden ja raporttioikeudet. App Check
täydentää niitä sovellus- tai laiteympäristön tarkistuksella.
Se ei ole käyttäjärooli, raportin validointi tai täydellinen suoja
kaikkea väärinkäyttöä vastaan.
[Firebase App Check](https://firebase.google.com/docs/app-check)

## onRequest-funktioiden tarkistus

Sovittu rajapinta käyttää Cloud Functions v2 onRequest -funktioita.
Asiakas toimittaa Firebase ID-tokenin Authorization-otsakkeessa.
Androidin lähetys ja omien raporttien luku vaativat lisäksi
App Check -tokenin X-Firebase-AppCheck-otsakkeessa.
Funktioiden yhteinen HTTP-sovitin tarkistaa vaaditun App Check -tokenin
Admin SDK:lla ja rajaa hyväksytyn Firebase-sovellustunnisteen
operaatiokohtaisesti. Toimiston lukureitin ensiversio ei vaadi App Checkiä.
Tunnistus ja EKYn oikeustarkistukset tehdään jokaisella reitillä.
Puuttuva tai kelpaamaton vaadittu token estää operaation.

Firestoren tai Authenticationin App Check -valinta konsolissa ei
itsessään lisää tätä tarkistusta onRequest-funktioon.
Callable/onCall-funktioiden enforceAppCheck-asetus ei ole tämän
HTTP-sopimuksen toteutustapa. Tuotekohtaisen Authentication-enforcementin
vaikutus Google-kirjautumiseen ja istunnon uusimiseen todennetaan
Androidissa ja desktopissa ennen sen käyttöönottoa.
[Oman HTTP-rajapinnan tarkistus](https://firebase.google.com/docs/app-check/custom-resource-backend) ·
[Callable-funktioiden erillinen ohje](https://firebase.google.com/docs/app-check/cloud-functions)

## Androidin suora APK-jakelu

Ensimmäinen Android-versio asennetaan APK-tiedostosta. Suunnittelun
lähtökohta on Play Integrity -provider. Firebase tukee myös Playn
ulkopuolista jakelua ja suosittelee vain näin jaettavalle sovellukselle:

| Asetus | APK-kokeen lähtökohta |
| --- | --- |
| PLAY_RECOGNIZED | Ei vaadita |
| LICENSED | Ei vaadita |
| Laitteen vähimmäiseheys | Device integrity |

Play-julkaisua edellyttävää oletusta ei voi käyttää suoraan tähän
jakeluun. Rekisteröi jaettavan APK:n allekirjoitussertifikaatti ja tee
palvelun vaatimat projektikytkennät. Todista asetukset oikealla
allekirjoitetulla APK:lla ja kohdelaitteella. Vaatimustaso kertoo,
mitä App Check voi kyseisessä jakelussa todentaa.
[Play Integrity ja jakelutavan asetukset](https://firebase.google.com/docs/app-check/android/play-integrity-provider#configure_advanced_settings_optional)

Token hankitaan verkkopyynnön yhteydessä. Sitä ei sidota pysyvästi
raporttiin tai lähetysjonoon. Tarkistuksen epäonnistuminen säilyttää
raportin jonossa ja tuottaa turvallisen palautteen.

## Desktopin hyväksytty ensiversio

**Hyväksytty 17.11.2026.** Desktopissa säilyvät Google-kirjautuminen
Firebase Authin kautta ja laitteella säilyvä istunto.
Oma laitetodiste, laiteavainten hyväksyntä ja oma App Check -provider
jätetään myöhemmäksi. Toimiston raporttien lukureitti toimii ensiversiossa
ilman App Check -vaatimusta.

Functions tarkistaa Firebase-istunnon, hyväksytyn UID:n, aktiivisen
yritysjäsenyyden ja toimiston lukuoikeuden jokaisessa sivupyynnössä.
Istunnon perumisen tarkistus ja käyttörajat kuuluvat suojausmalliin;
niiden tarkka elinkaari ja mitoitus viimeistellään
[identiteetti- ja suojaussopimuksessa](quality-and-testing.md#istunnon-perumisen-tarkennusehdotus).
Desktop saa vain oman yrityksen raporttilukuoikeuden. Kirjoitus,
muokkaus ja pilvikuittaus eivät kuulu siihen.

Tämä on operaation palvelinpolitiikka, ei App Check -virheen fallback
tai asiakkaan platform-otsakkeella valittava ohitus.
Työntekijän tunnus ei saa toimiston lukureittiä käyttöönsä.
Androidin vaadittu App Check säilyy sen omilla reiteillä.
Kelvollista toimiston istuntoa voi käyttää myös muusta HTTP-asiakkaasta:
ensiversio ei lupaa kutsun tulevan hyväksytystä EKY-asennuksesta.
Päätös ei muuta paikallisen runtimen trust-rajaa tai anna toteutuslupaa.

Firebase ei dokumentoi vastaavaa valmista natiivia Windows/Electron-
provideria. Webin reCAPTCHA Enterprise toimii rekisteröidyssä
verkkoympäristössä; se ei sellaisenaan todista asennetun desktop-
sovelluksen eheyttä. EKYn rajattua paikallista rendereriä ei muuteta
automaattisesti ulkoista koodia lataavaksi verkkosivuksi.
[Web-provider](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider) ·
[App Check JavaScript -rajapinta](https://firebase.google.com/docs/reference/js/app-check)

Selainvälitys tai oma provider tarvitsee myöhemmin uuden päätöksen.
Ensiversioon ei lisätä debug-tokenia tai sovellukseen upotettua yhteistä
salaisuutta. Hyväksytty lukureitin rajaus sekä Google → Firebase
-kirjautuminen, uusinta ja peruminen todennetaan rajatussa kokeessa.
Paikallisen raporttituonnin synteettinen koe voi edetä rinnalla.

## Todentaminen ennen käyttöönottoa

- Oikea APK saa kelvollisen tokenin kohdelaitteessa myös käynnistyksen
  ja verkkokatkon jälkeen. Kehityksen debug-provider ei korvaa näyttöä.
- Puuttuva, virheellinen ja väärän sovelluksen App Check -token
  torjutaan suojatulla reitillä. Kelvollinen App Check -token ei anna
  tuntemattomalle käyttäjälle tai väärälle yritykselle raporttioikeuksia.
- Istunnon uusiminen ja peruminen sekä odottavan raportin säilyminen
  todennetaan yhdessä Auth- ja App Check -tarkistusten kanssa.
- Hyväksytyn toimistotilin luku toimii ilman App Check -tokenia.
  Puuttuva/peruttu istunto, väärä yritys tai työntekijän yritys käyttää
  toimiston reittiä estyvät. Toimiston kirjoitus estyy.
  Asiakkaan platform-otsake ei muuta reitin suojausvaatimusta.
- onRequest-rajapinnan hyväksytyt ja hylätyt pyynnöt havaitaan
  turvallisesti ilman tokenien tai raporttisisältöjen lokitusta.
  Konsolin tuotekohtaisten mittarien ei oleteta kattavan omaa API:a.

Tarkistusten käyttöönottojärjestys sovitaan kokeiden perusteella.
Synteettisen testin tai emulaattorin onnistuminen ei ole tuotannon
suojaustodiste. Uudet SDK-riippuvuudet hyväksytään erikseen ennen
asentamista projektin riippuvuusohjeen mukaisesti.

## Desktopin suojausvaihtoehdot

**Vertailu 17.11.2026.** Ensimmäinen vaihtoehto on hyväksytty
ensiversioon yllä kuvatulla rajauksella. Muut säilyvät myöhempinä
vaihtoehtoina. [Desktopin kirjautumis- ja istuntoluonnos](desktop-cloud-session.md)
määrittää vielä todennettavan Google → Firebase -kokeen.

Googlen dokumentoidut valmiit providerit kattavat Apple-, Android-
ja web-ympäristöt. Webin reCAPTCHA Enterprise edellyttää hyväksyttyä
verkkodomainia; tuotannon avaimeen ei lisätä localhostia.
Tämän perusteella sitä ei suunnitella suoraan EKYn paikalliseen
rendereriin eikä pidetä Windows-binaarin aitoustodisteena.
[Providerit](https://firebase.google.com/docs/app-check) ·
[Web-providerin domain-raja](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider)

| Vaihtoehto | Todellinen suoja ja lisätyö |
| --- | --- |
| Rajattu toimiston lukureitti ilman desktopin App Check -vaatimusta | Firebase Auth, perumisen tarkistus, aktiivinen hyväksytty jäsenyys, yritys- ja toimintaraja sekä palvelinpuolen käyttörajat säilyvät. Ei erillistä todistetta siitä, että kutsu tuli aidosta desktop-sovelluksesta. Varastettua kelvollista istuntoa voisi käyttää myös toisesta asiakkaasta. Hyväksytty ensiversioon 17.11.2026; Androidin App Check ei muutu. |
| Erillinen HTTPS-selainvälitys ja webin App Check | Voi todentaa selainvaiheen reCAPTCHA-mallilla. Tarvitsee oman sivun, sidotun kertakäyttöisen handoffin ja myöhempien hakujen/uusinnan sopimuksen. Ei sellaisenaan todenna asennettua desktop-binaaria tai tee App Checkistä pysyvää istuntoa. |
| Oma App Check -provider | Vaatii todellisen lisätodisteen ja palvelinpuolen validoinnin, esimerkiksi erikseen suunnitellun laitehyväksynnän. Pelkkä Firebase ID-tokenin vaihtaminen App Check -tokeniksi ei osoita sovelluksen eheyttä. Avainten, uusinnan, perumisen ja laitevaihdon ylläpito lisää työmäärää. |

Oma provider tarvitsee palvelinpuolen todisteentarkistuksen ennen
tokenin myöntämistä; asiakkaan antamaa app ID:tä tai upotettua yhteistä
salaisuutta ei pidetä todisteena.
[Oman providerin asiakas-/palvelinraja](https://firebase.google.com/docs/app-check/web/custom-provider)

Ensimmäistä vaihtoehtoa ei kytketä fallbackiksi App Check -virheessä.
Hyväksytty palvelinpolitiikka rajaa sen vain toimiston sallittuun
lukuoperaatioon. Asiakkaan platform-otsake
ei voi poistaa tarkistusta. Työntekijän lähetys ja oma luku säilyvät
Androidin vaaditun App Checkin ja omien raporttioikeuksien takana.

Authentication-tuotteen App Check -enforcement ja omien onRequest-
reittien tarkistus ovat erillisiä. Authentication-enforcement hylkää
vahvistamattomat pyynnöt tuotekohtaisesti, joten desktopin alkuperäisen
kirjautumisen ja refresh-kulun yhteensopivuus on osoitettava ennen
sen käyttöönottoa. Oma lukureitti ei voi ohittaa Auth-palvelun estoa.
[Enforcementin vaikutus](https://firebase.google.com/docs/app-check/enable-enforcement)

## Turvallisuusvertailu ja rajatun laitehyväksynnän arvio

**Myöhemmän laajennuksen arvio 17.11.2026.** Oma laitetodiste on
siirretty ensiversion ulkopuolelle. Alla oleva arvio ei ole sen
toteutuspäätös. Kahden käyttäjän määrä tai kirjoituskielto ei poista
raporttien luottamuksellisuusriskiä.

Firebase Auth ja toimintokohtaiset oikeudet tunnistavat hyväksytyn
käyttäjän. Erikseen hyväksytty laiteavain voi lisätä suojaa pelkän
Firebase-istunnon varastamista vastaan, jos palvelin vaatii lisäksi
todisteen avaimen hallinnasta ja sitoo sen kyseiseen käyttäjään,
yritykseen ja sallittuun toimintaan. Lisäkomponentti ei kuitenkaan
automaattisesti tee kokonaisuudesta turvallisempaa: sen hyväksyntä,
todisteiden tarkistus ja elinkaari on suunniteltava ja testattava.

Myöhemmin arvioitava rajattu laitehyväksyntä voisi sisältää:
desktopin oma avainpari, erillinen ylläpitäjän hyväksyntä ja
palvelimen antaman kertakäyttöhaasteen allekirjoitus.
Hyväksyntää ei saa saada automaattisesti pelkällä samalla
Firebase-istunnolla, jonka varastamista vastaan suojaudutaan.
Tämä on arvioitava vaihtoehto, ei hyväksytty protokolla.

Todiste osoittaisi hyväksytyn avaimen hallinnan. Se ei todista
muuttamatonta EKY-binaaria tai haittaohjelmatonta Windowsia.
Windowsin safeStorage/DPAPI ei suojaa saman käyttäjän oikeuksilla
toimivalta toiselta prosessilta.
[Electronin tallennussuojan rajat](https://www.electronjs.org/docs/latest/api/safe-storage)

Tavallinen App Check -token tunnistaa sovelluksen appId:n; se ei
itsessään sido raporttipyyntöä yksittäiseen laitteeseen tai Firebase
UID:hen. Avaimen sulkeminen voi estää uuden tokenin myöntämisen,
mutta ei sellaisenaan mitätöi jo myönnettyä tokenia. Sekä Auth- että
App Check -tokenin varastaminen voi sallia uusintakäytön niiden
voimassaolon aikana. Kertakäyttöhaaste ei tee siitä saadusta
tokenista kertakäyttöistä.
[App Check -tokenin sisältö](https://firebase.google.com/docs/reference/admin/node/firebase-admin.app-check.decodedappchecktoken) ·
[Tokenin voimassaolo](https://firebase.google.com/docs/app-check/custom-provider?hl=en)

Ennen valintaa on ratkaistava todistus raporttipyynnössä, käyttäjä- ja
yrityssidonta, laitteen sulkemisen vaikutus jo myönnettyihin tokeneihin,
avaimen vaihto ja koneen katoamisesta palautuminen.
Auth-enforcementin, ensimmäisen kirjautumisen ja oman providerin
käynnistysjärjestys ei saa muodostaa keskinäistä tokenivaatimusta,
jota uusi hyväksytty laite ei pysty täyttämään.

Google tarjoaa oman providerin virallisen liitynnän myös desktopia
varten. Todisteen tarkistus voidaan toteuttaa Cloud Functionsissa
Firebase Admin SDK:lla; erillistä omaa palvelinkonetta ei tarvita.
Todisteen turvallisuus ja ylläpito jäävät kuitenkin EKYn vastuulle.
Admin SDK:n palvelintunnuksia ei toimiteta desktopiin.
[Oman providerin vastuut](https://firebase.google.com/docs/app-check/custom-provider?hl=en)

Alustava työmääräarvio: rajattu sopimusluonnos noin 1–3 työpäivää ja
tekninen prototyyppi noin 1–2 työviikkoa toimivan peruskirjautumisen
päälle. Tämä on suunnitteluarvio, ei tuotantovalmiuden tai toimituksen
lupaus. Palautuminen, peruminen, paketointi ja turvallisuustestit
tarkentavat kokonaisarvion. Täysi laitteisto- ja ohjelmistoeheyden
attestaatio olisi erillinen, tässä arvioimaton kokonaisuus.

Native Auth -kokeen onnistuminen ei yksin anna tuotantolupaa.
Myöhempi laitetodiste päätetään erikseen kuvatun suojaustavoitteen,
todennettavan lisähyödyn ja ylläpitotyön perusteella.
