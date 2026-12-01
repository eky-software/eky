# Pilvisivutuksen suojaus ja alkuperäisen raportin turvallinen vastaanotto

**Sivutuksen käytös ja rajattu vastaanotto hyväksytty.** Myös kursorin
otsakesiirto, HMAC-muoto, avaimet ja elinkaari hyväksyttiin kohdan 2
mukana 17.11.2026. Myös JSON-jäsentäminen, metadatarajat ja kompaktin
siirtosisällön sarjallistus on hyväksytty
[yhteisessä siirtosopimuksessa kohdassa 3](android-delivery.md#yhteinen-v1-siirtosopimus).
Desktopin paikallisen alkuperäisen vertailu ja sitä tarkentava
WR_FETCH_LOCAL_ORIGINAL_INVALID-syy on hyväksytty
[kohdassa 4](desktop-storage-and-recovery.md). Paikallisen cursor-virheen
[tilakytkentä on hyväksytty kohdassa 5](desktop-views-and-lifecycle.md#virheet-diagnostiikka-ja-tuleva-näyttö).
Tämä täydentää [hakusopimusta](read-api.md),
[vastaanottoa](reception.md) ja
[turvallisuusvelvoitteita](quality-and-testing.md#turvallisuusrajat-ja-niiden-todentaminen).

## Hyväksytty sivutuksen käytös ja rajattu vastaanotto

- Jokainen manuaalinen haku alkaa alusta. Saman kierroksen jatko alkaa
  viimeisen palautetun `(cloudReceivedAt, reportId)` -parin jälkeen.
  Raporttitunniste erottaa samaan aikaan saapuneet raportit ja jatko
  toimii myös viimeksi palautetun dokumentin poistuttua.
- Haku voi nähdä uuden raportin samalla tai seuraavalla kierroksella.
  Ennen omaa sivuaan poistettu raportti voi jäädä hakematta.
  Valmistuminen merkitsee tämän kierroksen sivutuksen päättymistä.
  Aiemmat vahvistetut paikalliset tuonnit säilyvät.
- Vastaanotto katkaisee lukemisen, kun luetut tavut ylittävät
  sovitun rajan, myös ilman luotettavaa `Content-Length`-otsaketta.
  Nykyinen [yleinen JSON-lukija](../../../apps/backend/src/http/readJsonRequestBody.ts)
  lukee pyynnön kokonaan. Työraportin rajattu lukeminen todennetaan
  omassa transportissa ja pilvivastauksen vastaanottavassa sovittimessa.

## Hyväksytty perusta ja tämän palan rajaus

Säilyvät 20 raporttia / 1 MiB per sivu, 256 KiB per raportti,
15 minuutin desktop-haku, 1 000 raporttia ja 400 pilviyritystä.
Manuaalinen uusi haku alkaa alusta. Ristiriita tai virhe pysäyttää haun,
aiemmat vahvistetut tuonnit säilyvät. Toimisto lukee pilveä; pilven
muokkausta, kuittausta tai tietokannan synkronointia ei lisätä.

Turvallisuus on koko ketjun ominaisuus. Kirjautuminen ja HTTPS eivät
korvaa syötteen tarkistusta tai turvallista SQL-/UI-/PDF-käyttöä.
Raportin vapaassa tekstissä saa olla esimerkiksi lainausmerkkejä ja
koodilta näyttävää tekstiä. Suojaus ei perustu kiellettyjen sanojen listaan.

## Jatkosivun pyyntö ja lokiraja

Ehdotettu reitti säilyy `GET /v1/office/work-reports`.
Ensimmäinen pyyntö ei sisällä jatkotietoa. Jatkosivulla käytetään yhtä
`X-Eky-Work-Report-Cursor`-otsaketta. Query-parametreja tai GET-bodya
ei sallita. Tämä tarkentaa aiemman `cursor`-parametrin siirtopaikan;
kyseessä on sama sivutus, ei uusi palvelu tai kirjautuminen.

- Authorization sisältää Firebase ID-tokenin normaalisti.
- Cursor-otsakkeen on oltava yksi arvo, enintään **512 ASCII-merkkiä**.
  Tyhjä, toistuva tai yhdistetyksi pilkkulistaksi muutettu arvo hylätään.
  Rajat tarkistetaan ennen purkamista; alustan otsakekäsittely todennetaan.
- Palvelin vahvistaa istunnon, hyväksytyn jäsenyyden, yrityksen ja
  toimiston lukuoikeuden jokaisessa sivupyynnössä. Cursor ei anna oikeutta.
- Asiakas ei anna yritystä, Firestore-polkua, suodatinta, järjestystä,
  sivukokoa tai seuraavan sivun URL:ia. Vahvistettu palvelinkonteksti
  ja nimetyt repository-operaatiot omistavat nämä.
- Desktop kutsuu vain hyväksyttyä HTTPS-kohdetta; tokenia ja cursoria
  ei välitetä uudelleenohjauksella toiseen osoitteeseen.
- Vastauksen `nextCursor` säilyy merkkijonona tai null-arvona. Se ei
  kuulu rendererille, SQLiteen tai varmuuskopioon.

Peruste otsakkeelle: Cloud Run luo request-logit automaattisesti, ja
Cloud Loggingin `requestUrl` sisältää kyselyosan. Otsake vähentää
normaalin sivutuksen URL-vuotoriskiä, mutta ei yksin todista lokien
turvallisuutta. [Cloud Run -lokit](https://docs.cloud.google.com/run/docs/logging) ·
[requestUrl-kenttä](https://docs.cloud.google.com/logging/docs/reference/v2/rest/v2/LogEntry#HttpRequest)

Toteutuksessa tarkistetaan myös middleware, SDK, HTTP-client, trace,
proxy, alustan request-logit ja kaikki lokiviennit. Authorization,
cursor-otsake, vastauksen `nextCursor` ja raaka raporttisisältö eivät
kuulu teknisiin lokeihin. Sovelluksen query-hylkäys ei estä alustaa
kirjaamasta saapuneen väärän pyynnön URL:ia. Todennetaan synteettisellä
arvolla myös tämä tapaus ja rajataan kyseisen reitin queryllisten
request-logien säilytys/vienti omistavan pilvilokisopimuksen mukaan.
Pelkkä oman loggerin testi tai yksi sink-suodatin ei todista koko reittiä.
Lokien poissulku ei ole väite, ettei alusta koskaan muodostaisi merkintää.

## Kursorin eheys, sidonta ja elinkaari

Ehdotettu siirtomuoto on neliosainen `v1.kid.payload.mac`.
`kid` on 1–16 merkin ASCII-tunniste joukosta A–Z, a–z, 0–9, alaviiva
ja yhdysmerkki; se valitsee vain ennalta ladatun avainrenkaan jäsenen.
Asiakas ei voi valita salaisuuspolkua tai kryptografista algoritmia.

Payload on rajattu, kanonisesti sarjallistettu UTF-8-JSON-taulukko,
jossa on tasan kolme arvoa tässä järjestyksessä:

1. `expiresAtUnixSeconds`: turvallinen positiivinen kokonaisluku.
2. Viimeisen palautetun raportin `cloudReceivedAt` alla sovitussa muodossa.
3. Sen kanoninen UUIDv4-`reportId`.

Payload ja 32 tavun HMAC-SHA-256-varmenne koodataan kanonisella
base64urlilla ilman paddingia. Purettu payload rajataan **256 tavuun**;
koko cursorin 512 merkin raja sisältää kaikki neljä osaa.
Muut muodot, väärä versio, tuntematon avain ja vääränpituinen MAC hylätään.

MACin syöte on UTF-8-JSON-taulukon yksiselitteinen sarjallistus:
käyttötarkoitusvakio `eky.work-report-office-cursor`, formaattiversio,
`kid`, payloadin koodattu merkkijono, luotettu ympäristö,
pilviyritys, Firebase UID, reittivakio ja järjestysversio 1.
Sidontatiedot tulevat palvelimelta ja nykyisestä vahvistetusta toimijasta,
eivät cursorin sisältä. Niitä ei sarjallisteta payloadiin.
MAC tarkistetaan ennen payloadin sisällön käyttöä kyselyparametreina.
Sama token ja eri UID/yritys/ympäristö/reitti eivät kelpaa.

Käytetään alustan HMAC-toteutusta ja samanpituisten tavujonojen
ajoitusvertailulta suojattua vertailua; ei omaa salausalgoritmia.
Node.js:n `node:crypto` tarjoaa `createHmac`- ja `timingSafeEqual`-toiminnot.
Sovitin tarkistaa pituudet ennen vertailua ja koko käsittelyketjun
virheet palautetaan turvallisesti. [Node.js crypto](https://nodejs.org/api/crypto.html)

HMAC ei salaa payloadia. Aikaleima ja raporttitunniste ovat edelleen
luottamuksellista jatkotietoa, vaikka käyttäjän ja yrityksen tunnisteet
eivät ole payloadissa. Tämä ei muuta hyväksyttyä HTTPS-/Firestore-salauslinjaa.

**Hyväksytty voimassaolo: 16 minuuttia** ensimmäisen jatkokursorin luonnista.
Palvelin asettaa absoluuttisen määräajan omalla UTC-kellollaan; jokainen
jatkokursori säilyttää saman määräajan. Hetkellä `now >= expiresAt`
cursor hylätään. Sivu tai tokenin uusinta ei pidennä aikaa.
Tämä antaa minuutin varan paikallisen 15 minuutin hakubudjetin rinnalle;
pilvi-instanssien kellojen toiminta todennetaan. Desktopin oma monotoninen
aikaraja pysyy itsenäisenä eikä ota lisäaikaa cursorista.

Saman cursorin luku samassa valtuutetussa kontekstissa on sallittu sen
voimassaoloaikana, esimerkiksi hyväksytyssä 401-uusinnassa.
Cursor ei ole paikallisen start-luvan kaltainen kertakäyttöinen lupa.
Erillistä pilven cursor-rekisteriä ei tarvita. TTL ei rajoita käyttäjän
avaamien uusien hakukierrosten määrää eikä korvaa palvelun käyttörajoja.

Virhe palauttaa hyväksytyn **400 / `invalid_cursor`** -vastauksen ilman
raakaarvoja tai tietoa oikeasta avaimesta/sidonnasta. Auth-/oikeusvirhe
säilyttää oman 401/403-rajan. Puuttuva palvelimen avainkonfiguraatio on
palvelun häiriö, ei asiakkaan väärennetyksi väitetty cursor.
Desktop pysähtyy näkyvästi ja säilyttää aiemmat tuonnit; se ei vaihda
hiljaa ensimmäisen sivun hakuun.

### Avaimen omistaja ja kierto

Ympäristökohtaiset 32 satunnaisen tavun avaimet säilytetään Secret
Managerissa ja sidotaan vain niitä tarvitsevaan lukufunktioon.
Avainrengas sisältää enintään kaksi avainta ja yhden allekirjoittavan
aktiivisen avaimen. Tuotanto-, kehitys- ja testisalaisuudet erotetaan.
Avain ei kuulu lähdekoodiin, APK:hon, desktopiin tai vastaukseen.
[Functions ja Secret Manager](https://firebase.google.com/docs/functions/config-env)

Hallittu kierto etenee: kaikki palvelevat revisiot oppivat uuden avaimen
tarkistuksen samalla kun vanha vielä allekirjoittaa → vaihdetaan
allekirjoitus uuteen → poistetaan vanha tarkistus vasta vanhan viimeisen
mahdollisen myöntämisen, 16 minuutin TTL:n ja varmistetun kellovaran jälkeen.
Käyttöönotto todentaa myös eri revision allekirjoittaman cursorin lukemisen.
Pelkkä salaisuuden version luonti ei todista kaikkien instanssien vaihtumista.
Todetussa avainvuodossa käynnistetään hätämitätöinti: kaikki vanhaa
avainta hyväksyvät revisiot poistetaan liikenteestä, mukaan lukien
saavutettavat suorat/tagatut reitit, tai lukupalvelu suljetaan kunnes
korvaava revisio palvelee turvallisesti. Pelkkä Secret Manager -version
poisto tai deaktivointi ei poista käynnistyksessä ladattua avainta
jo käyvästä prosessista. Kaikilla saavutettavilla reiteillä todennetaan
vanhan avaimen cursorin torjunta ennen palvelun avaamista; suljettu
reitti ei myönnä raporttilukua. Jo hyväksyttyä vastausta ei voi perua
jälkikäteen. Katkennut haku aloitetaan myöhemmin käsin alusta.
[Cloud Runin salaisuuksien elinkaari](https://docs.cloud.google.com/run/docs/configuring/services/secrets)
Tässä ei luoda tai vaihdeta avaimia.

## Vastauskuori, aikaleima ja turvallinen jäsentäminen

Kohdassa 3 hyväksytty sopimus lukitsee [read-api.md:n nykyisen onnistumiskuoren](read-api.md#onnistunut-hakuvastaus)
`responseVersion: 1`:ksi. Vain nimetyt kentät sallitaan.
Lähdemetadatalle on hyväksytty seuraavat rajat.
Raportin vapaaehtoinen authorName on erikseen
[hyväksytty sisältökenttä](android.md#oma-nimi-profiili-ja-raportin-tekijänimi),
ei tämän taulukon varmennettu lähettäjätunnus. Se validoidaan myös
paikallisesta alkuperäisestä ja kuuluu koko sisältövertailuun.


| Kenttä | Raja |
| --- | --- |
| `environmentId` | 1–64 ASCII-merkkiä, A–Z/a–z/0–9/alaviiva/yhdysmerkki; luotetusta konfiguraatiosta. |
| `cloudCompanyId` | Sama sallittu merkkijoukko, 1–128 merkkiä; palvelimen vahvistama yritysavain. |
| `submittedByUid` | 1–128 UTF-16-koodiyksikköä ja enintään 512 UTF-8-tavua, kelvollinen Unicode; Firebase-identiteetin alkuperäinen arvo ilman trimmausta. |
| `cloudReceivedAt` | Tasan 27 ASCII-merkkiä: `YYYY-MM-DDTHH:mm:ss.ffffffZ`. |

Aikaleima validoidaan oikeaksi UTC-kalenteriajaksi (vuosi 0001–9999,
sekunti 00–59). Firestoren sekunnit ja nanosekunnit muunnetaan ilman
mikrosekuntien pudottamista: tallennettu nanosekuntiosa on jaollinen
tuhannella. Millisekuntinen `Date` ei yksin riitä järjestysavaimeksi.
Firestore tallentaa aikaleimat mikrosekuntien tarkkuudella.
[Firestoren tietotyypit](https://firebase.google.com/docs/firestore/manage-data/data-types)

Desktop rajaa oikeasti luetut tavut, validoi UTF-8:n ja lukee ehjän
kokonaisen JSONin ennen ensimmäistä raporttikirjoitusta.
Hyväksytyt v1-jäsentämisen lisäehdot ovat:

- Enintään **16 sisäkkäistä objektia/taulukkoa**, juuri tasolla 1.
  Raja tarkistetaan ennen rajoittamatonta rekursiota tai olion rakentamista.
- Saman objektin päällekkäiset avaimet hylätään, myös JSON-escapejen
  purkamisen jälkeen samoiksi tulevat nimet. Tavallinen `JSON.parse`
  ja myöhempi kenttävalidointi eivät yksin todista tätä ominaisuutta.
- V1:n numeeriset kentät siirretään tavallisina ei-negatiivisina
  ASCII-kokonaislukutokeneina, enintään 16 numeroa, ilman desimaalia,
  eksponenttia, etumerkkiä tai ylimääräisiä etunollia. Kentän oma
  hyväksytty arvoväli ja turvallisen kokonaisluvun raja tarkistetaan
  lisäksi. Liukuluvuksi pyöristynyt murtoluku ei saa kelvata sadasosaksi.
- Tuntemattomat kentät hylätään ennen kenttien poimintaa.
  Ulkoista oliota ei yhdistetä asetuksiin tai domain-olioon yleisellä
  deep-merge-/mass assignment -operaatiolla.
- V1 ei lisää gzip-/brotli-raporttipakkausta. Todellisen HTTP-ketjun
  mahdollinen automaattinen pakkaus/purku tunnistetaan kokeessa.
  Adapteri joko todentaa pakkaamattoman vastaanoton tai työ pysähtyy
  erilliseen rajatun purkamisen sopimukseen; muistirajaa ei ohiteta.

Duplikaattiavaimet, väärä JSON, UTF-8, koko, syvyys tai yllä määritellyn
numeerisen siirtomuodon rikkominen ovat koko sivun jäsennysvirheitä:
sivulta ei kirjoiteta mitään. Yhteisen kuoren
väärä versio/lähde/tyyppi estää myös koko sivun. Kelvollisen kuoren
sisällä raportin sisältöskeema ja sallitut kentät tarkistetaan
raporttijärjestyksessä; virhe säilyttää aiemmat vahvistetut tuonnit.

Rajat ovat EKYn hyväksytty siirtosopimus, eivät Firebase-kiintiöitä. Parseriadapterin
valinta ja Kotlin/TypeScript-vastaavuus todennetaan ennen toteutuksen
hyväksyntää. Tämä ei hyväksy uutta parserikirjastoa tai geneeristä omaa
parserikehystä. JSONin standardi sallii toteutusten eroavan esimerkiksi
päällekkäisten nimien käsittelyssä, joten sovellus määrittelee oman
tiukemman rajansa. [JSON-standardi](https://www.rfc-editor.org/rfc/rfc8259.html)

## Järjestys ja alkuperäisen vertailu

Palvelin käyttää hyväksyttyä avainparia `(cloudReceivedAt, reportId)`
ja valmiiksi nimettyä Firestore-kyselyä luotetun yrityksen sisällä.
Cursorin tarkistetut arvot ovat `startAfter`:n arvoja, eivät kenttänimiä
tai asiakkaan kyselylause. Ankkuridokumentin ei tarvitse enää olla olemassa.
[Firestoren monikenttäinen kursori](https://firebase.google.com/docs/firestore/query-data/query-cursors)

Desktop vertaa kelvollisia mikrosekuntiaikoja ja kanonisia ASCII-UUID:ita
samalla järjestyksellä sivun sisällä ja sivujen välillä. Avainparin pitää
kasvaa tiukasti; sama tai taaksepäin etenevä avain pysäyttää käsittelyn.
Cursorin merkkijonosta ei päätellä järjestystä. Raporttitunnisteen
toistuminen myöhemmälläkin sivulla pysäyttää kierroksen; enintään
1 000 jo käsitellyn ID:n joukko pysyy ajokohtaisessa muistissa.
Aiemman hakukierroksen sama alkuperäinen on normaali duplikaatti,
saman kierroksen toistettu rivi on sivutuksen häiriö.

Avainparin kelpoisuus, kasvaminen ja ID:n toisto tarkistetaan
raportti kerrallaan ennen kyseisen raportin kirjoitusta. Virhe
pysäyttää kyseiseen raporttiin; sitä ennen vahvistetut tuonnit säilyvät. Jos Functions huomaa oman
sivuaineistonsa virheen, se palauttaa koko pyynnön virheen, kuten
[aiemmin sovittiin](read-api.md#puuttuva-järjestyskenttä-ja-palvelimen-aineistovirhe).

Alkuperäiset verrataan validoituina rakenteina, ilman uutta hashia:

- Vertaa lähdeympäristö, pilviyritys, raportin `schemaVersion` ja koko
  raportti sekä `submittedByUid` ja ensimmäinen `cloudReceivedAt`.
- Objektien omien avainten joukko ja arvot ratkaisevat; avainjärjestys,
  JSONin rakenteelliset välilyönnit ja saman merkin eri escape-esitys eivät.
- Taulukon pituus ja järjestys sekä tekstin tarkat Unicode-arvot,
  välilyönnit ja rivinvaihdot säilyvät. Ei NFC-/trim-/locale-muunnoksia.
  Puuttuva kenttä, tyhjä teksti ja null ovat eri asioita; null on
  kelvollinen vain sen nimenomaisesti sallivassa sisältöskeemassa.
- Hakuvastauksen `responseVersion`, cursor, hakuaika, paikallinen
  tuontiaika, toimiston työversio, Toimiston lisätiedot ja käsittelymerkintä
  eivät osallistu alkuperäisvertailuun.
- Validoi myös säilytetty alkuperäinen tuetun oman versionsa mukaan,
  mukaan lukien sen lähde-/vastaanottometadata. Tarkista paikallisen
  UID:n ja ajan rajat sekä sisäisen reportId:n vastaavuus luetun
  yritysrajatun tietokantarivin avaimeen ennen vertailua. Kelvoton
  paikallinen metadata tai avainristiriita on paikallinen eheysvirhe;
  kahden muuten ehjän alkuperäisen pysyvien lähdetietojen ero on
  alkuperäisristiriita. Saapuvan lähteen yritysraja tarkistetaan ensin.
  Vioittunut paikallinen alkuperäinen ei ole lupa korvata sitä
  pilvikopiolla eikä yksin todiste hyökkäyksestä.

Ensiversion kompaktin säilytettävän sisältö-JSONin koko mitataan
pilvi-/desktop-sovittimen sovitusta UTF-8-sarjallistuksesta: ei rakenteen
ylimääräistä whitespacea, avaimet version määräämässä järjestyksessä.
Merkkijonossa käytetään lainausmerkille `\"` ja kenoviivalle `\\`
sekä lyhyitä `\b`, `\f`, `\n`, `\r`, `\t` -esityksiä.
Muut C0-ohjausmerkit esitetään muodossa `\u00xx` pienin heksakirjaimin;
kauttaviiva ja muut kelvolliset Unicode-merkit tavallisina UTF-8-tavuina.
Sama 256 KiB:n raja koskee tätä sekä Androidin todellista lähetysbodya.
Tarkka sarjallistus todennetaan yhteisillä rajatapauksilla; tavujen
ero ei silti korvaa yllä määriteltyä rakenteellista vertailua.

## Syöte pysyy tietona kaikissa kerroksissa

Nämä toteuttavat nykyisiä EKY-periaatteita; turvallisuus ei perustu
haitallisten merkkijonojen arvaamiseen tai SQL-sanojen suodattamiseen.

| Hyökkäystapa | Vaadittu raja tässä ketjussa |
| --- | --- |
| SQL-injektio | Kaikki arvot bindataan parametreina. Taulu, sarake ja lajittelusuunta tulevat sallituista vakioista. Myös jo kannassa ollut sisältö käsitellään epäluotettuna. |
| Firestore-kyselyn tai oikeuskenttien manipulointi | Nimetty kysely ja kenttäpoiminta; ulkoinen JSON ei määritä yritystä, oikeutta, käsittelytilaa, auditin toimijaa tai vastaanottoaikaa. |
| Tallennettu XSS | Lista, katselu ja muokkaus käyttävät tekstisolmuja/-kenttiä. Raporttia ei tulkita HTML:ksi tai suoritettavaksi Markdowniksi eikä käytetä `innerHTML`:ssä. |
| Komento-, polku- tai URL-injektio | Raportista ei muodosteta komentoa, tiedostopolkua, tuontinimeä tai verkkokohdetta. URL:n näköinen teksti ei käynnistä hakua tai avausta. |
| PDF-sisällön väärinkäyttö | PDFKitille annetaan validoitua tekstiä; raportti ei määrää PDF-toimintoja, linkkejä, fontteja, kuvalähteitä tai vientipolkua. |
| Oikeuksien kierto vaihtamalla tunnistetta | Functions tarkistaa käyttäjän/yrityksen/toiminnon jokaisella sivulla; SQLite-adapteri käyttää backendin vahvistamaa yritystä jokaisessa raporttihaussa ja muutoksessa. |
| Resurssien kulutus | Tavumäärät, syvyys, rivit ja ajat rajataan. Sivutus ei ohita kohdassa 2 hyväksyttyjä palvelimen pyyntönopeusrajoja. |
| Loki-injektio ja tietovuoto | Vain suljetut tekniset syyt ja hyväksytyt projektiot. Ei raporttitekstiä, raw erroria, tokenia tai cursoria lokeihin tai tukipakettiin. |

SQL-suojaus noudattaa [EKYn SQL-sääntöjä](../dependency-policy.md#sql-adapterisäännöt)
ja parametrisoitujen arvojen periaatetta.
[OWASP: SQL-injektion torjunta](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html)
Turvallinen tekstiesitys ja HTML:ää tulkitsevien rajojen välttäminen
ovat eri asia kuin pelkkä syötevalidointi.
[OWASP: XSS-torjunta](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html)

Firestore-palvelinkirjasto ohittaa asiakaspuolen Security Rulesit.
Siksi suoran asiakaskäytön esto ja Functionsin omat tarkistukset
tarvitaan molemmat; IAM rajaa palveluidentiteetin valtuudet.
[Firebase: palvelinkirjastojen raja](https://firebase.google.com/docs/firestore/security/rules-conditions)

Mahdollinen myöhempi paikallinen kielimalli saa raportin aineistona,
ei järjestelmäohjeena tai lupana suorittaa työkalukutsuja.
AI-liitos ja kuvien käsittely saavat myöhemmin omat sopimuksensa.

## Virheiden näkyvyys ja tuleva näyttö

Toimistolle näytettävä viesti käyttää hyväksyttyä suomenkielistä palautetta ja varmistettuja
laskureita. Alkuperäisristiriita ei korvaa aiempaa raporttia.
Jäsennys-/kuori-/sivutusvirhe käyttää paikallista
`WR_FETCH_RESPONSE_INVALID`:ia, kelvoton raportti
`WR_FETCH_REPORT_INVALID`:ia, väärä lähdesidonta
`WR_FETCH_SOURCE_MISMATCH`:ia ja ero ehjään alkuperäiseen
`WR_FETCH_ORIGINAL_CONFLICT`:ia. Tuntematon versio säilyy
`WR_FETCH_VERSION_UNSUPPORTED`:ina.

**Kohdassa 5 hyväksytty tilasyy:** tiukasti validoitu pilven
400 / `invalid_cursor` kääntyy paikalliseksi `WR_FETCH_CURSOR_INVALID`-syyksi.
Tila etenee hyväksytyn päättämismallin mukaan `failed`:iin vasta omistettujen
töiden päätyttyä. Viesti säilyttää aiemman ohjeen:
”Haun jatkaminen ei onnistunut. Aloita haku uudelleen.”
Sama toistuva virhe ohjataan selvitykseen. Tuntematon 400 tai rikkinäinen
virhekuori pysyy `WR_FETCH_RESPONSE_INVALID`:ina; se ei todista vanhenemista.
Uusi syy ei lisää tilakuvan kenttiä. Ilman paikallista lisävirhettä se
käyttää `interrupted` / warn / failure -tapahtumaa, teknistä koodia
`WR_FETCH_CURSOR_INVALID` ja vaihetta `validatePage`; ei incident-kopiota.
Tämä rajattu enum-/tapahtumalaajennus hyväksyttiin kohdassa 5.
Katalogin ja lukijoiden toteutuskytkentä ei ole vielä valmis.

**Kohdassa 4 hyväksytty diagnoositarkennus:** tuetun paikallisen alkuperäisen
todettu validointivirhe saa teknisen koodin
`WR_FETCH_LOCAL_ORIGINAL_INVALID` ja vaiheen `compareOriginal`.
Julkinen tilavastaus käyttää olemassa olevaa `WR_FETCH_INTERNAL_ERROR`:a.
Todettu paikallinen sisältövirhe erotetaan ehjien alkuperäisten erosta.
Tämä lisää yhden sallitun teknisen koodin `failed`-tapahtumaan ja
sen minimoituun incident-projektioon; hyväksytty tekninen sallintalista
sisältää nyt tämän seitsemäntenä paikallisena syynä.
Katalogin ja lukijoiden kytkentä tehdään toteutuksen rinnalla.
Diagnostics-/tukiprojektio säilyttää turvallisen syyn, ei raakaa sisältöä.

Tuleva yhteinen testipaketti kattaa:

- cursorin MAC-/muoto-/pituusvirheen, väärän käyttäjän/yrityksen/ympäristön/
  reitin/järjestysversion, tyhjän/kahden/pilkkulistaksi yhdistetyn otsakkeen,
  vanhenemisen rajan ja saman määräajan säilymisen kaikilla sivuilla
- saman UID:n ja yrityksen sallitun yhden 401-uusinnan samalla cursorilla
  sekä cursor-virheen manuaalisen uusintaohjeen eron rikkinäisestä vastauksesta
- saman aikaleiman useat raportit sivurajan yli, poistuneen ankkurin,
  ennen omaa sivuaan poistuneen raportin, ennen tai jälkeen nykyisen
  avainparin haun aikana ilmestyvän raportin, taaksepäin etenevän avaimen
  ja saman ID:n toiston saman kierroksen aikana
- molemmat avainkierron revisiot, puuttuvan konfiguraation, hätämitätöinnin
  kaikilla saavutettavilla reiteillä ja oikeuden poistumisen muuten
  kelvollisella cursorilla
- duplikaattiavaimet, escape-ekvivalentit nimet, liian syvän JSONin,
  virheellisen UTF-8:n sekä pitkän murtoluvun ja eksponentin torjunnan
- samat SQL-, HTML-, URL- ja polkunäköiset merkkijonot raportissa,
  tallennuksen jälkeisessä listahaussa, katselussa ja PDF:ssä
- semanttisesti saman JSONin eri avainjärjestyksellä, muutetun
  rivijärjestyksen, välilyönnit, CRLF/LF:n, null/puuttuvan arvon ja mikrosekunnit
- sivun yhteisen virheen, raportin kohdalla pysähtymisen, ristiriidan,
  paikallisen alkuperäisen virheen ja toimiston muutosten säilymisen
- teknisen koodin, suomenkielisen palautteen, lokimäärän ja tarkoitettujen
  Diagnostics-/tukipaketti-/incident-projektioiden oikean ketjun
- synteettisten salaisuus-/cursor-/sisältöarvojen puuttumisen lokeista
  myös 400/401/403/429/5xx-polussa ja väärän queryn käsittelyssä.

Testit suunnitellaan ja tehdään toteutuksen rinnalla
[yhteisen laatuohjeen](quality-and-testing.md) mukaan.
Tämä on dokumentti- ja lähdearvio; sovellusta, pilviasetuksia tai
hyökkäyskoetta ei ole tässä ajettu. Lopun Codex Security -katselmus
täydentää toteutuksen aikana tehtävää tarkistamista.

## Tämän paketin jälkeen avoinna

[365 vuorokauden säilytys ja toistonestomerkintä](cloud-retention.md)
sekä [pilven pääsysopimus ja käyttörajat](cloud-access-and-limits.md)
on hyväksytty. Myös [Androidin offline-jono, lähetys ja pilvikuittaus](android-delivery.md),
yhteinen v1-jäsennys sekä lähetyssisällön vertailu hyväksyttiin kohdassa 3.
Myös [desktopin SQLite ja palautus](desktop-storage-and-recovery.md),
mukaan lukien paikallisen alkuperäisen tarkka vertailu, on hyväksytty kohdassa 4.
[Desktopin näkymät ja elinkaari](desktop-views-and-lifecycle.md) hyväksyttiin kohdassa 5 ja [PDF:n tekninen sopimus](pdf-preview-contract.md) kohdassa 6. Pilvilokien säilytyksen ja pysäyttävän aineistovirheen ylläpitomenettelyn viimeistely, toteutuksen näyttö ja mahdollisten uusien riippuvuuksien erillinen hyväksyntä kuuluvat käyttöönottoa edeltävään työhön.
