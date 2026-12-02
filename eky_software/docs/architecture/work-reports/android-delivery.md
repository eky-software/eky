# Androidin offline-jono, lähetys ja pilvikuittaus

**Kohta 3 hyväksytty 17.11.2026. Ei toteutusta.**
Hyväksyntä kattaa lähetysketjun, omien raporttien luvun, yhteisen
v1-siirtosopimuksen, paikallisen eristyksen sekä automaattisen
pilvivarmistuksen ja laitteiden välisen sovellusdatasiirron rajauksen.
Aiemmin sovittu lähetyslukitus, pysyvä raporttitunniste ja pilven
muuttumaton alkuperäinen säilyvät. Alla on hyväksytty tarkka
toimitusmalli. Kohta 2 on [hyväksytty](cloud-access-and-limits.md).
Tämä ei hyväksy SDK-riippuvuuksia, palveluasetuksia tai toteutuksen aloitusta.

[Androidin rakenne](android.md) omistaa kerrosjaon.
Room-adapteri tallentaa; application-palvelu lukitsee ja koordinoi;
WorkManager-adapteri ajastaa; HTTPS-adapteri lähettää. UI seuraa
paikallista tilaa eikä lähetä raporttia suoraan Firebaseen.
JSON, kuittaus ja virheluokat ovat Kotlinin ja Functionsien
versionoitu sopimus, eivät yhteinen tietokanta tai domainin SDK-riippuvuus.

## Luonnos ja muuttumaton lähetyspyyntö

- Luo luonnokselle kryptografisesti satunnainen, pienaakkosinen
  **UUIDv4-reportId** jo ilman verkkoa. Tunniste säilyy pilveen,
  desktopiin ja myöhempään laskutuksen lähdeviitteeseen.
- Ensimmäinen käyttöönotto vahvistaa verkossa Google/Firebase-UID:n,
  ympäristön, Firebase-projektin ja yrityksen. Tallenna vahvistettu
  paikallinen sidonta. Saman sidonnan luonnosta voi jatkaa useita päiviä
  verkotta. Puhelimen kello ei päätä pilven vastaanottoaikaa.
- **Lähetä** validoi nykyisen luonnoksen, annetut määrät ja
  [hyväksytyt sisältö- ja kokorajat](validation-and-limits.md).
  Yksi Room-transaktio tarkistaa luonnoksen revision, lukitsee raportin
  sekä tallentaa täsmälliset UTF-8-JSON-tavut ja yhden jonotietueen.
  Virhe peruu koko transaktion: lomake säilyy luonnoksena.
- Jonotietue sisältää paikallisen jonotunnisteen, reportId:n,
  alkuperäisen sidonnan, jäädytetyn bodyn sekä siirron tilan,
  tilaversion, lähetysyritysten laskurin ja mahdollisen aikaisimman uusinta-ajan.
  Sisältöön ei lisätä Firebase-tokenia, roolia tai käyttäjän valitsemaa
  yritystä. Pilven metadata pysyy erillään raportin JSONista.
- Kaksoispainallus palauttaa saman jo lukitun raportin ja jonotietueen.
  Offline-lähetys lukitsee samoin kuin verkkolähetys. Sen jälkeen ei
  muokata sisältöä eikä vaihdeta tunnistetta virheen kiertämiseksi.

Roomin transaktio ja WorkManagerin ajastus eivät ole yhteinen transaktio.
Ajastus tehdään vasta pysyvän tallennuksen jälkeen.
[Roomin transaktiot](https://developer.android.com/reference/androidx/room/RoomDatabaseKt)

## Jonon tilat ja taustatyö

| Pysyvä tila | Työntekijälle näkyvä merkitys |
| --- | --- |
| `queued` | Raportti on lukittu ja odottaa lähetystä tai yhteyttä. |
| `retry_wait` | Toimitusta ei ole vahvistettu; uusi yritys odottaa yhteyttä tai sallittua aikaa. |
| `action_required` | Kirjautuminen, oikeus, App Check, sidonta tai pysyvä virhe vaatii toimia. |
| `received` | Pilven vahvistettu vastaanotto ja kuittaus on tallennettu paikallisesti. |

Luonnos ei ole jonotila. **Lähetetään** on nykyisen yrityksen
väliaikainen näyttötila; kaatuminen ei saa jättää pysyvää sending-lukkoa.
`action_required` sisältää suljetun teknisen syyn ja oikean käyttäjätoimen.
Korjattu kirjautuminen voi vapauttaa kirjautumiseston saman sidonnan
jonolle. Sisältö- tai tunnisteristiriita ei vapaudu automaattisesti.

Ajasta verkkoyhteyttä vaativa, jonotunnisteella yksilöity WorkManager-työ.
Input-data sisältää vain paikallisen jonotunnisteen. Käytä yhtä
lähetyspolkua sekä etualalla että taustalla. Yksityinen koordinaattori
sallii sovelluksessa yhden aktiivisen raportti-POSTin kerrallaan.
Pysäyttävä virhe yhdessä raportissa ei estä muiden kelvollisten raporttien
lähetystä; koko identiteettiä koskeva esto pysäyttää sen sidonnan työt.

Paikallinen tilaversio, lähetysyrityksen omistustunniste ja istunnon
ajosukupolvi suojaavat jokaisen tilapäivityksen. Uloskirjautuminen ja
uudelleenkirjautuminen kasvattavat ajosukupolvea myös samalla UID:llä
ja yrityksellä; vanha callback ei kelpaa uuden istunnon tulokseksi. Myöhäinen epäonnistuminen ei saa kumota `received`-tilaa.
Vanhan työn vastaus ei päivitä uudelle käyttäjälle tai uudelle yritykselle
näkyvää tietoa. Päällekkäisen HTTP-yrityksen mahdollisuus ratkaistaan
lisäksi palvelimen idempotenssilla, ei olettamalla verkon täsmälleen
yhden kerran toimitusta.

Sovita Roomin keskeneräiset työt ajastuksiin käynnistyksessä,
sovellukseen palatessa sekä onnistuneen saman tilin kirjautumisen jälkeen.
Palauta kesken jääneen yrityksen omistajuus hallitusti. Sovittimen
toteutussopimus todistaa myös ajastuksen ja työn päättymisen kilpailun:
uusi heräte ei saa kadota jo päättyvään yksilöityyn työhön.
WorkManagerin valmistuminen ei itsessään merkitse pilvivastaanottoa.
Androidin taustarajoitusten vuoksi tarkkaa lähetyshetkeä ei luvata.
[WorkManagerin työn hallinta](https://developer.android.com/develop/background-work/background-tasks/persistent/how-to/manage-work)

## Tunnistus ja odotettu yritys

Ensimmäisen kirjautumisen ja sidonnan uudelleenvahvistuksen hyväksytty
reitti on **GET /v1/me/report-access**. Se vaatii Firebase Authin,
työntekijän oikeuden ja Androidin App Checkin. Vastaus on enintään
4 KiB, `responseVersion: 1`, `Cache-Control: no-store`, eikä pyyntö
sisällä bodya, querya tai asiakkaan antamaa yritysvalintaa.
Se palauttaa palvelimen vahvistamat ympäristö-, projekti-, UID- ja
yritystiedot sekä sallitut omien raporttien toiminnot. Arvot validoidaan
ennen paikallisen sidonnan tallennusta.

**POST /v1/work-reports** lähettää jäädytetyn raportti-JSONin
HTTPS:llä ennalta määrättyyn palveluun. Authorization sisältää saman
UID:n tuoreen Firebase ID-tokenin ja X-Firebase-AppCheck voimassa olevan
sallitun sovelluksen todisteen. Tokenit haetaan lähetysyrityksen aikana;
niitä ei säilytetä jonossa. Ei automaattisia uudelleenohjauksia.

Hyväksytty yritysehto on **X-Eky-Expected-Company**-otsake: yksi
1–128 merkin ASCII-arvo merkkijoukolla A–Z/a–z/0–9/alaviiva/yhdysmerkki.
Se tulee jonon alkuperäisestä vahvistetusta sidonnasta.
Palvelin johtaa yrityksen aina omasta jäsenyystiedostaan ja vain
**vertaa** otsaketta siihen. Otsake ei valitse yritystä eikä anna oikeutta.

Tarkistus toistetaan samassa Firestore-kirjoitustransaktiossa jäsenyyden
ja oikeuksien kanssa myös transaktion uusinnassa. Saman UID:n
yritysvaihdos lähetyksen aikana ei saa siirtää vanhaa raporttia uuteen
yritykseen. Poikkeama saa rajatun **403 / context_mismatch** -virheen:
raportti säilyy lukittuna selvitykseen, vieraan yrityksen tietoja ei palauteta.
Puuttuva tai vääränmuotoinen otsake on 400 / invalid_request.
Pelkkä ennen POSTia tehty pääsyn tarkistus ei sulje tätä kilpailutilannetta.

Sama odotetun yrityksen ehto koskee omien raporttien lukua.
Readiness-gate, suljettu rekisteröityminen ja kohdan 2 oikeustarkistukset
säilyvät; worker ei saa käyttää toimiston reittiä App Checkin kiertämiseen.

## Pilvitallennus ja kuittaus

Functions validoi rajatun bodyn ja raportin, vahvistaa käyttäjän sekä
App Checkin ja tekee [sovitun atomisen tallennuksen](cloud-retention.md):
jäsenyys/oikeus, yritysvertailu, yrityksen ja reportId:n toistonesto,
raportti ja uuden raportin vuorokausivaraus. Kaikki lukuehdot käsitellään
ennen transaktion kirjoituksia. Ensimmäinen vastaanottoaika on palvelimen
aika. Sama sallittu uusinta palauttaa alkuperäisen ajan.

Hyväksytty vastaus on **HTTP 200** sekä ensimmäiseen hyväksyntään että
saman raportin saman sisällön uusintaan, vasta vahvistetun commitin jälkeen.
Body on enintään **4 KiB UTF-8**, tyyppi application/json ja no-store.
Se ei sisällä raporttitekstiä tai desktop-vastaanoton tilaa.
[Kolmen päivän kylppäriraportin](cloud-relay.md#json-esimerkki-monipäiväisestä-raportista) ensimmäinen lähetys ja hyväksytty uusinta palauttavat saman kuittauksen.

```json
{
  "responseVersion": 1,
  "source": {
    "environmentId": "example-environment",
    "cloudCompanyId": "example-company"
  },
  "reportId": "2b6eaa52-7b44-4ee1-9af9-1dbdbce5ac1d",
  "receipt": {
    "submittedByUid": "example-worker",
    "cloudReceivedAt": "2026-11-16T08:30:00.123456Z"
  }
}
```

Android tarkistaa koko kuoren, version, lähdesidonnan, oman UID:n,
reportId:n ja aikaleiman. Se tallentaa kuittauksen ja `received`-tilan
samassa Room-transaktiossa ja vasta sitten näyttää **Vastaanotettu pilveen**.
Toimisto hakee raportin erikseen.

Jos palvelin ehti tallentaa mutta vastaus katosi, sovellus sulkeutui
tai kuittauksen paikallinen tallennus epäonnistui, vastaanotto on
Androidille vielä epäselvä. Uusinta käyttää **samaa ID:tä ja samoja tavuja**.
Viallinen, ylikokoinen tai katkennut 200-vastaus ei ole onnistumistodiste.
Aikakatkaisu, työn pysäytys tai uloskirjautuminen eivät todista jo
aloitetun pilvikirjoituksen peruuntumista. Lukittua epäselvää raporttia
ei poisteta, avata muokattavaksi tai kopioida automaattisesti uudelle ID:lle.

## Uusinta ja virheiden näkyvyys

Hyväksytyt Androidin rajat: HTTP-yritys enintään **30 sekuntia**,
yhden worker-ajon lähetyskäsittely enintään **60 sekuntia** mukaan lukien
tokenien hankinta ja yksi sallittu 401-uusinta. Oikea määräaika rajaa
myös SDK-odotuksen ja mitätöi myöhäiset tulokset.
POSTien aloitusväli on samassa sovelluksessa vähintään **7 sekuntia**,
myös tokenin uusinnan jälkeiselle POSTille; odotus kuluttaa työbudjettia.

| Tulos | Jonon käsittely ja työntekijän palaute |
| --- | --- |
| Verkko, aikakatkaisu, 500/503 tai epäselvä vastaus | Säilytä lukittu sisältö, näytä odotus ja käytä kasvavaa uusintaviivettä. Ei uutta reportId:tä. |
| 429 / `rate_limited` | Tallenna kokonaislukusekunteina validoitu Retry-After (1–86 400 s) ja estä HTTP-uusinta vähintään siihen asti. Sovelluksen avaus ja käsiyritys eivät ohita sitä. |
| 401 / `unauthorized` | Vain yksi rajattu ID-tokenin pakotettu uusinta ja saman POSTin uusinta samalle UID:lle ja sidonnalle tässä ajossa. Jatkuva 401 pysäyttää jonon kirjautumistoimeen. |
| `session_revoked` | Ei vanhan istunnon uusintaa; pyydä Google-kirjautuminen ja vahvista sama sidonta. |
| `user_disabled` / `user_unavailable` | Pysäytä kyseisen tunnuksen pilvityöt, säilytä paikalliset tiedot ja ohjaa ylläpitoon. |
| 403 / `forbidden` tai `context_mismatch` | Ei kirjautumissilmukkaa. Oikeus tai yrityssidonta selvitetään ylläpidossa. |
| 403 / `app_check_invalid` | Varmennettu puuttuva/virheellinen tai väärän sovelluksen App Check -token. Enintään yksi sovittimen rajattu tokenin uudelleenhankinta samassa työbudjetissa; jatkuva esto ohjaa sovellus-/laiteasetusten tarkistukseen. Tuntematon 403 ei todista App Check -virhettä. |
| 400 / `invalid_report`, 413 / `payload_too_large`, 415 / `unsupported_media_type` | Ei automaattista sisältömuutosta; säilytä lukittu raportti ja ohjaa toimistoon/ylläpitoon. |
| 409 / `report_conflict` tai `report_id_unavailable` | Pysyvä esto ja selvitys. Ei automaattista uutta tunnistetta eikä tietoa aiemmasta raportista. |

Pilvivirhe käyttää [sovittua suljettua virhekuorta](read-api.md#virheet-ja-käyttäjän-seuraava-toimi),
enintään **8 KiB**. Virheet eivät kaiuta sisältöä, otsakkeita tai raakaa
poikkeusta. Tuntematon 4xx, kuten 400 / invalid_request, pysähtyy
yleiseen selvitystoimeen; tuntematon 5xx tai virheellinen onnistumiskuori
jättää toimituksen epäselväksi hallittuun uusintaan.
UI:n suomennos ja seuraava toimi johdetaan teknisestä koodista.
**Yritä uudelleen** ei poista sidonta-/sisältöestoa tai palvelimen odotusta.

Tilapäisen virheen lähtöviive on **30 sekuntia**, kasvava WorkManagerin
exponential-backoff; alustan enimmäisviive tarkistetaan valitulla versiolla.
Palvelimen odotus tallennetaan erikseen ja tarkistetaan ennen jokaista
HTTP-yritystä, vaikka ajastin heräisi aiemmin. Pelkkä WorkManager-backoff
ei toteuta Retry-After-sopimusta. Palvelimen ilmoittama lähetysrajan odotus säilytetään yksityisesti
avaimella ympäristö + Firebase-projekti + yritys + lähetysoperaatioryhmä.
Se kattaa kaikki tämän yrityksen paikalliset jonotyöt myös UID:n vaihtuessa.
Tämä on pieniä käyttömääriä varten konservatiivinen yhdistäminen:
myös UID-kohtainen 429 voi viivyttää saman yrityksen muita paikallisia
tilejä. Uusi odotus yhdistetään max-operaatiolla; kirjautuminen,
käsiyritys tai lyhyempi myöhempi vastaus ei lyhennä voimassa olevaa odotusta.
Odotuksen mittaus käyttää käynnistyksen aikana monotonista kelloa;
restartin ja seinäkellon muutoksen käsittely todennetaan erikseen.
Palvelimen laskurit ovat aina lopullinen rajoitus.
Väärä tai puuttuva Retry-After käyttää turvallista kasvavaa viivettä.
App Checkin varmennuspalvelun häiriö on 503 / service_unavailable,
ei varmaksi väitetty app_check_invalid.
[WorkManagerin viiveet ja uusinta](https://developer.android.com/develop/background-work/background-tasks/persistent/getting-started/define-work)

Kirjautumis- ja App Check -uusinnat jakavat **yhden ylimääräisen POSTin**
katon worker-ajoa kohti. SDK:n omat automaattiuusinnat eivät saa luoda
sopimuksen ulkopuolisia raportti-POSTeja. Normaali verkon odottaminen
ei täytä lokia eikä tuota jatkuvia käyttäjähälytyksiä.

## Yhteinen v1-siirtosopimus

Hyväksytty sopimus ottaa yhteiseksi Android–Functions–desktop-rajalle
[v1-jäsennyksen ja metadatan](cloud-read-integrity.md#vastauskuori-aikaleima-ja-turvallinen-jäsentäminen):
UTF-8, suljetut kentät, enintään 16 rakennetason syvyys, duplikaattiavainten
torjunta, täsmälliset kokonaislukutokenit ja mikrosekuntinen UTC-aika.
HTTP-vastaanotto rajaa todelliset tavut ennen rajoittamatonta jäsentämistä.
Runtimejen mahdollinen automaattinen body-parsinta/purku todennetaan.

Hyväksytty valinnainen authorName kuuluu nyt v1-raporttiin. Profiilista
kopioitu arvo jäätyy samalla kuin muu JSON; tuntemattomat kentät
hylätään edelleen. Nimikentän puuttuminen ja annettu nimi eivät ole
sama alkuperäinen sisältö. Nimi ei korvaa palvelimen submittedByUid:tä.

POSTin toistonestossa verrataan validoidun reportId:n koko
schemaVersion-kohtaista sisältöä ja alkuperäistä lähettäjää. Objektin
avainjärjestys ja rakenteellinen whitespace eivät ratkaise; taulukoiden
järjestys ja tarkat tekstiarvot ratkaisevat. Mitään kenttää ei hiljaisesti
trimmata, normalisoida tai pudoteta vertailusta. Sama sisältö käyttää
[hyväksyttyä kompaktin sarjallistuksen sopimusta](cloud-read-integrity.md#järjestys-ja-alkuperäisen-vertailu)
256 KiB:n säilytysrajan mittaamiseen. Lähettäjän metadata ei tule bodysta.
Desktopin [alkuperäisvertailu](cloud-read-integrity.md#järjestys-ja-alkuperäisen-vertailu) hyväksyttiin kohdassa 4.

Kuvat, kuitit, hinnat, laskun muodostus, kohdelista ja uusi liiterakenne
eivät tule tämän v1:n kentiksi. Myöhempi liitesopimus voi viitata
pysyvään reportId:hen erillisellä metadatalla ja Cloud Storage -objektilla.
Nykyistä raportin toistonestoa ei käytetä muuttuvan liitteen päivitysreittinä.

## Omien raporttien luku ja paikallisen datan suojaus

Hyväksytty **GET /v1/me/work-reports** rajataan aina vahvistettuun UID:hen
ja yritykseen. Se käyttää App Checkiä, odotetun yrityksen otsaketta,
samaa v1-lukukuorta sekä enintään 20 raportin / 1 MiB:n sivua.
Lukujen aloitusväli on vähintään **1 250 ms** saman sovittimen sisällä;
pääsyn tarkistus lasketaan samaan lukubudjettiin.
Manuaalinen verkkopäivitys alkaa alusta, ja sivuja jatketaan loppuun
kohdan 2 HMAC-cursorilla, mutta workerin omalla käyttötarkoitusvakiolla
`eky.work-report-worker-cursor` ja omalla reittisidonnalla.
Toimiston cursoria ei hyväksytä työntekijän reitillä.

Omien raporttien manuaalinen haku pysähtyy näkyvästi verkkovirheeseen,
429:ään, 5xx:ään tai virheelliseen sivuun. Ei taustalla alkavaa uutta
lukukierrosta. Saman kontekstin rajattu Auth-/App Check -uusinta sallii
yhteensä yhden ylimääräisen GETin kierroksessa samoissa aika- ja pyyntörajoissa.
403 / app_check_invalid erottuu forbidden- ja context_mismatch-koodeista;
tuntematonta 403:a ei tulkita App Check -uusintaluvaksi.

Lukukierroksen turvakatot ovat desktopin tavoin 1 000 raporttia,
400 HTTP-GET-yritystä ja 15 minuuttia; sivuyritys enintään 30 sekuntia.
Ei jatkuvaa Firestore-listeneriä. Paikalliset raportit näkyvät myös offline.
Pilviluku säilyttää alkuperäisen muuttumattomana; ristiriita pysäyttää
kierroksen ja säilyttää vanhan paikallisen aineiston. Ensiversiossa
pilvilistan luku ei muuta epäselvän outbox-työn tilaa: sama POST selvittää
sen kuittauksen. Pilven 365 vrk:n säilytys ei lupaa ikuista uuden laitteen
historiaa eikä yksin määritä paikallisten kopioiden poistoa.

Paikalliset raportit ja Room ovat sovelluksen yksityisessä sisäisessä,
laitteen lukitukseen sidotussa tallennuksessa. Ei omaa salasana- tai
salausjärjestelmää eikä uutta tietokantasalausriippuvuutta tässä vaiheessa.
Laitteen näytön lukitus kuuluu pilotin käyttöön. Offline-toiminta perustuu
aiemmin vahvistettuun paikalliseen sidontaan: palvelimella tehtyä
perumista ei voida todeta ilman verkkoyhteyttä.

Uloskirjautuminen pysäyttää vanhan sidonnan ajot ja piilottaa sen tiedot.
Raportteja ei poisteta samalla. Uusi UID tai yritys ei näe vanhaa jonoa
eikä saa sitä lähetettäväkseen. Vanhan sidonnan tietojen jatkaminen
vaatii saman tilin ja yrityksen uudelleenvahvistuksen. Käynnissä olleen
POSTin epäselvä tulos säilyy vanhassa sidonnassa selvitystä varten.

**Hyväksytty tietosuojavalinta:** raportit, jono, sidonta ja istuntotiedot
suljetaan Androidin automaattisen pilvivarmistuksen ja laitteiden välisen
sovellusdatasiirron ulkopuolelle. Pelkkä allowBackup-lippu ei riitä
kaikilla laitteilla; versio- ja siirtotapakohtaiset säännöt todennetaan.
Tämän seurauksena laitteen rikkoutuminen, sovelluksen poistaminen tai
sen tietojen tyhjennys voi hävittää lähettämättömät luonnokset ja jonon.
Pilveen vastaanotettuja omia raportteja voi hakea uudelleen säilytysajan
rajoissa. Luonnosten oma varmistus ja paikallinen poistopolitiikka ovat
erillinen myöhempi päätös; tästä ei luvata varmuuskopioitua luonnosta.
[Androidin backup- ja siirtosäännöt](https://developer.android.com/identity/data/autobackup)

## Diagnostiikka ja tuleva näyttö

[EKYn diagnostiikka-, lokitus- ja testaussopimus](quality-and-testing.md#android-ja-pilvi)
koskee myös tätä ketjua. Kotlinin ja Functionsien testit tarkistavat
tarkan teknisen syyn; UI näyttää ymmärrettävän suomenkielisen toimen.
Suunniteltavat syyryhmät ovat paikallinen tallennus, yhteys/odotus,
kirjautuminen, App Check, oikeus/sidonta, validointi, ristiriita ja
kuittauksen kelpoisuus. Tarkat tapahtumanimet ja suljetut enum-arvot
viimeistellään toteutussopimuksessa, eivät omana lokijärjestelmänä.

Tekniseen lokiin ei kirjoiteta raporttitekstiä, JSONia, UID:tä,
yritystunnistetta, tokenia, raakaa cursor-otsaketta tai SDK-poikkeusta.
Käytä turvallista, liiketoiminnasta irrallista teknistä korrelaatiota.
Auditin mahdolliset tunnistetiedot kuuluvat erikseen rajattuun auditointiin.

Tulevan näytön pitää kattaa ainakin:

- Monipäiväinen offline-luonnos, UUID:n säilyminen ja laskutuksen
  sadasosa-/yksikkösopimuksen vastaavuus.
- Kaksoispainallus, revision muutos, Room-rollback sekä katkos
  lukituscommitin ja WorkManager-ajastuksen välissä.
- Katkos ennen pilvicommittia, sen jälkeen ennen vastausta ja vastauksen
  jälkeen ennen Room-kuittausta. Jokaisessa sama ID, sama sisältö ja
  yksi alkuperäinen ensimmäinen vastaanottoaika.
- Rinnakkainen sender, ajastuksen päättymiskilpailu, prosessikatko,
  workerin pysäytys sekä myöhäinen virhe vastaanotetun kuittauksen jälkeen.
- 401:n yksi uusinta, erillinen App Check -esto, 403/409/429/503,
  Retry-After myös restartin/UID-vaihdon yli sekä yrityskohtaisen
  odotuksen max-yhdistäminen, virheellinen 200 ja paikallinen levyvirhe.
- Saman UID:n uudelleenkirjautumisen ajosukupolvi sekä vanhan callbackin esto.
- Tunnuksenvaihdon näkyvyys ja lähetysesto sekä saman UID:n yritysvaihto
  ennen POSTia ja jäsenyysmuutos Firestore-transaktion uusinnassa.
- Omien raporttien luku uudella laitteella, toisen työntekijän lukuesto,
  yritysrajat, cursorin väärä reitti ja puuttuminen lokeista.
- Backup-/siirtorajaus sekä allekirjoitetun APK:n Auth/App Check ja
  taustatyö oikealla kohdelaitteella.

Tämä on dokumenttisuunnitelma. WorkManager-, Room-, Auth- tai
pilvitestejä ei ole ajettu eikä uusia Android-riippuvuuksia asennettu.
