# Pilven kirjautuminen, oikeudet, työtilasidonta ja käyttörajat

**Kohta 2 hyväksytty 17.11.2026. Ei toteutusta.** Hyväksyntä kattaa
kirjautumisen, oikeudet, työtilasidonnan, virheluokat, pienemmät käyttörajat,
desktopin lukupyyntöjen tahdistuksen sekä kursorin suojauksen.
Google/Firebase-istunto, suljettu rekisteröityminen ja
[365 vuorokauden raporttisäilytys ja toistonestomerkintä](cloud-retention.md)
säilyvät sovittuina. Hyväksyntä koskee suunnitelmaa; kokeita tai
palveluasetusten muutoksia ei ollut tehty hyväksymishetkellä.

24.11.2026 [paikallinen emulaattorikoe](../../../apps/work-report-relay/README.md) todensi toimintokohtaiset oikeudet, yritysrajauksen ja jäsenyyden sulkemisen vaikutuksen olemassa olevaan istuntoon. Käyttörajat ja pääsyn tarkistusreitit sisältyvät nykyiseen paikalliseen testisarjaan. Android-laitteen varmennus kuuluu pilottiin.

[Pilvisopimus](cloud-relay.md) omistaa ajotavan ja oikeusjaon,
[desktopin istuntosuunnitelma](desktop-cloud-session.md) kirjautumiskulun
ja tokenien käsittelyn sekä [App Check -suunnitelma](app-check.md)
Androidin ja toimiston reittien eri vaatimukset.
[Users / Identity -vaiheen portti](../../product/user-roles.md#pysyvä-readiness-gate)
säilyy toteutuksen edellytyksenä. Tarkat pakettiversiot ja kokeiden
toteutusluvat käsitellään ennen toteutusta.

## Pilotin vastaanottava yritys

**Hyväksytty 17.11.2026.** Pilotilla on yksi raportteja vastaanottava yritys. Ylläpitäjä valitsee sen käyttöönotossa, liittää työntekijän ja toimiston tilit sen pilvijäsenyyksiin ja vahvistaa [vastaavan desktop-työtilan](#desktopin-yrityssidonta). Ensimmäisenä luotu paikallinen yritys voi olla vastaanottaja, kun ylläpitäjä vahvistaa sen. Yritysten luontijärjestys tai hakuhetkellä avoin työtila ei määrää kohdistusta.

Android saa vastaanottajan [pääsyn tarkistuksessa](android-delivery.md#tunnistus-ja-odotettu-yritys). Työntekijä voi lähettää ilman yritysvalintaa. Luonnos ja lähetysjono säilyttävät yrityssidontansa myös verkotta. Jos sidonta puuttuu tai on ristiriidassa palvelimen jäsenyyden kanssa, operaatio pysähtyy. Mobiilin usean yrityksen valinta jätetään myöhemmäksi.

## Käyttäjän hyväksyntä ja jäsenyys

1. Ylläpitäjä varmentaa hyväksyttävän Google-identiteetin ja ennakkoliittää
   sen Firebase UID:hen suljetun rekisteröinnin menettelyllä.
   Olemassa olevan sähköpostin samuus ei riitä Google-linkityksen todisteeksi.
2. Palvelimella on UID:hen sidottu hyväksyntätieto ja aktiivinen
   yritysjäsenyys. Ensiversiossa käyttäjällä on yksi ylläpidon valitsema
   aktiivinen raporttiyritys. Puuttuva, suljettu tai ristiriitainen
   jäsenyys estää raporttioperaation.
3. Jäsenyys sisältää yrityksen, aktiivisuuden ja suljetun toimintojoukon.
   Nämä luetaan palvelimen tiedoista joka pyynnöllä. Dokumenttiavaimet
   muodostaa adapteri vahvistetusta UID:stä turvallisella koodauksella.
   Asiakas ei anna Firestore-polkua tai yrityksen valintaa.
4. Aluksi työntekijä saa lähettää oman raportin ja lukea omansa.
   Toimisto saa lukea oman yrityksensä raportit.
   Toimiston oikeusjoukko säilyy pilvessä vain lukevana.
   Uudet hyväksytyt käyttäjät voidaan lisätä samalla ylläpitomenettelyllä.
5. UID tunnistaa kirjautujan. Employee/Worker kuuluu myöhempään
   liiketoimintamalliin omalla tunnisteellaan. Raportin alkuperäistä
   tekijää tai aiempien raporttien yritystä ei vaihdeta käyttäjähallinnassa.

Jäsenyysmuutoksen ja rajatun muutos-auditin Firestore-kirjoitus tehdään
samassa transaktiossa. Käyttöoikeuden lisääminen edellyttää tunnuksen
vahvistusta. Sulkemisessa jäsenyys estetään ensin ja tarvittaessa
Firebase UID:n istunnot perutaan erillisenä ylläpitotoimena.
Auth- ja Firestore-operaatioiden välille ei oleteta yhteistä transaktiota.
Toimiston raporttilukuoikeus ei anna tätä ylläpitovaltuutta.

Käyttäjän lisääminen ei edellytä uutta sovellusjulkaisua.
Ylläpito käyttää nimettyä IAM-rajattua menettelyä. Hallintaoperaation
ajokomento ja ylläpitäjän pääsyn palautus dokumentoidaan yksityiseen
käyttöohjeeseen ennen pilottia. Authin oman tilinluonnin esto testataan
myös suoralla Auth-rajapinnalla.
[Firebase-käyttäjien itsepalvelu](https://firebase.google.com/docs/auth/users#user_self-service)

## Jokaisen pilvipyynnön tarkistus

| Järjestys | Ehdotettu tarkistus |
| --- | --- |
| HTTP-reuna | Hyväksytty reitti ja metodi, sisältötyyppi, rajatut otsakkeet ja todellinen tavumäärä. Bodyttomalla reitillä ylimääräinen body torjutaan. |
| Androidin sovellustodiste | Työntekijän lähetys ja oma luku vaativat App Checkin ja sallitun appId:n. Toimiston reitin politiikka vaatii toimisto-oikeuden. Asiakkaan platform-otsake ei muuta politiikkaa. |
| Käyttäjän tunnistus | Firebase ID-token varmennetaan odotettuun projektiin ja hyväksyttyyn Google-kirjautumistapaan. Admin SDK tarkistaa allekirjoituksen ja tokenin ajat. |
| Istunnon voimassaolo | Peruminen ja Auth-käyttäjän deaktivointi tarkistetaan Admin SDK:n `verifyIdToken(token, true)`-mallilla joka suojatussa pyynnössä. |
| Jäsenyys ja oikeus | Palvelin lukee aktiivisen hyväksynnän, yritysjäsenyyden ja toiminnon oikeuden. Pyyntöjen yli säilyvää oikeusvälimuistia ei käytetä. |
| Käyttöbudjetti ja sisältö | Hajautettu käyttölaskuri tarkistetaan ennen raporttihakua tai -kirjoitusta. Syöte validoidaan ja käsitellään luotetun yrityskontekstin sisällä. |

Saman pyynnön tarkistettu konteksti voi kulkea käyttötapaukseen
muuttumattomana. Lähetyksen kirjoitustransaktio lukee kaikki hyväksyntää,
jäsenyyttä ja oikeutta määräävät dokumentit ennen kirjoituksia.
Se tarkistaa aktiivisuuden, saman yrityksen ja lähetysoikeuden uudelleen
myös jokaisella transaktion uusintakierroksella. Aiemmin laskettua
sallivaa päätöstä ei käytetä uusinnan oikeustarkistuksena.
Perumistarkistus tarvitsee Auth-palvelun lisäkutsun.
Tunnistuspalvelun tilapäinen häiriö palautetaan palveluhäiriönä.
[Firebase-tokenin tarkistus](https://firebase.google.com/docs/auth/admin/verify-id-tokens) ·
[Perumisen ja deaktivoinnin tarkistus](https://firebase.google.com/docs/reference/admin/node/firebase-admin.auth.baseauth#baseauthverifyidtoken)

Raporttiliikenteen istunto välitetään Authorization-otsakkeessa.
Tämän rajapinnan valtuutus ei perustu selaimen automaattisesti lähettämään
evästeeseen. Rajapinta ei myönnä selaimen CORS-käyttöoikeutta. Android ja main
käyttävät natiiviasiakasta. Google-kirjautumisen callback tarkistaa
state- ja nonce-arvot, ja koodinvaihto käyttää PKCE:tä.
[HTTP-funktioiden CORS-asetus](https://firebase.google.com/docs/functions/http-events#configuring_cors_cross-origin_resource_sharing)

Firestore-asiakaskäyttö estetään Security Rulesilla. Palveluidentiteetin
IAM sallii vain tarvittavat Auth-luvut, Firestore-operaatiot ja erikseen
sidotut Secret Manager -salaisuudet. Ylläpito käyttää erillistä valtuutta.
Palvelinpuolen Firestore-kirjasto ohittaa asiakkaiden Security Rulesit,
joten Functionsin yritys- ja oikeustarkistus tarvitaan myös kelvollisella
tokenilla.
[Firestore-palvelinkirjastot ja IAM](https://firebase.google.com/docs/firestore/security/get-started) ·
[Funktioon sidotut salaisuudet](https://firebase.google.com/docs/functions/config-env#secret_parameters)

## Desktopin yrityssidonta

Ensisidonta perustuu ylläpidon hyväksymään pariin.
Pilvipää on ympäristö, Firebase-projekti ja pilviyritys.
Paikallinen pää on nykyisestä luotetusta runtimesta todennettu
yritysidentiteetti ja backup-lineage.
[ADR-0011](../../decisions/ADR-0011-local-multi-workspace-company-model.md)
omistaa paikalliset tunnisteet.

- Backend välittää aktiivisen kannan yrityksen ja lineagen mainille
  yksityisen työprosessin ready-viestissä. Main vertaa lineagea hyväksytyn
  työtilakäynnistyksen tulokseen ennen asetuksen lukemista. Puuttuva tai
  virheellinen identiteetti estää sidonnan käytön.
- Pilotissa omistaja vahvistaa yritysparin erillisessä käyttöönotossa ennen
  ensimmäistä raporttihakua. Toimiston luku- ja muokkausoikeuksilla voi
  käyttää jo vahvistettua työtilaa. Sidonnan luominen tai vaihtaminen
  edellyttää omistajan omaa vahvistusta. Omistaja valitsi tuoreen
  Google-kirjautumisen. Ensimmäisessä käyttöönotossa omistaja kirjautuu
  ensin toimistotilillään. Palvelin tunnistaa omistajan ennen
  vahvistuspyynnön tallentamista. Omistaja vahvistaa näytetyn yritysparin
  tämän jälkeen uudella Google-kirjautumisella. Tavalliset raporttihaut
  käyttävät voimassa olevaa toimistoistuntoa.
  Palvelin tarkistaa ennalta hyväksytyn omistajan
  Firebase UID:n, Google-kirjautumistavan, projektin, istunnon peruutuksen ja
  kirjautumisajan (`auth_time`). Pelkkä tunnisteen uusiminen ei riitä.
  Omistaja näkee ennen hyväksyntää sekä paikallisen yrityksen että
  pilviyrityksen ja erillisen hakulupavalinnan. Kertakäyttöinen vahvistus
  koskee vain näytettyä paria, toimijaa ja valintaa. Main tarkistaa ne ja
  työtilan sukupolven vielä tallentaessaan. Vaihtunut työtila, peruutus tai
  vanhentunut vahvistus edellyttää uutta hyväksyntää.
- Omistajan valinta on käytettävissä viisi minuuttia. Vahvistusyrityksen
  omistaja- ja yritystiedot poistetaan aktiivikannasta viimeistään 24 tunnin kuluttua
  aloituksesta. Sama määräaika koskee käyttämättä jäänyttä vahvistusta.
  Yritysparin vahvistusyrityksen tunniste ja valinnan tiiviste varataan
  pilotin loppuun, jotta kumpaakaan ei voi käyttää uudelleen. Pilotin
  päättyessä ylläpito sulkee vahvistuspalvelun ja poistaa molemmat
  varaukset aktiivikannasta. Työraporttien oma säilytysaika käsitellään erikseen.
- **Pilottia koskeva varmuuskopiopäätös 30.11.2026.** Lauantaisin otettuun
  suojattuun Firestore-varmuuskopioon voi jäädä vahvistuspyynnön aloitusaika
  ja väliaikainen sidontatiiviste kopion säilytysajaksi, enintään 90 päiväksi.
  Ennen palautetun kannan käyttöönottoa ylläpito tyhjentää keskeneräiset
  vahvistukset ja tarkistaa ajantasaista, luotettua vertailutietoa vasten, että
  myös kopion ottamisen jälkeen käytetyt tunnisteet pysyvät estettyinä.
  Jos tätä ei voida osoittaa, yritysparien vahvistus pidetään suljettuna.
- Omistaja myöntää käyttöönotossa erillisellä valinnalla paikallisen
  `fetchWorkReports`-hakuluvan juuri vahvistetun työtilan varmennetulle
  toimistokäyttäjälle. Oletuksena hakulupa on suljettu. Haku edellyttää
  samanaikaisesti paikallista katseluoikeutta, tätä hakulupaa ja Google-tilin
  voimassa olevaa `readCompany`-jäsenyyttä samassa pilviyrityksessä.
  Luvan poisto tai työtilan vaihto katkaisee myös jo alkaneen haun.
  Uudelleenmyöntö käynnistää uuden valtuuden.
  Pelkkä kirjautuminen aktiivisessa työtilassa, yritysnimi tai
  sähköpostiosoite ei muodosta sidontaa.
- Hyväksytty pari tallennetaan versionoituun, workspace-kohtaiseen
  adapteriasetukseen mainin johtaman runtime-juuren alle.
  Main sitoo käytön omaan workspaceId:hen, aktiiviseen UID:hen ja
  elävään runtime-sukupolveen. Työtilarekisterin v1 → v2 -muunnos kuuluu
  Electron mainille. Pilvisidonta säilytetään rekisteristä erillään.
- Asetus ja suojattu Firebase-istunto kuuluvat laitekohtaiseen tilaan
  business-backupin ulkopuolelle. Uusi työtila ja backupista tuonti
  tarvitsevat oman hyväksytyn sidonnan. Olemassa olevan työtilan
  palautuksen jälkeen nykyinen sidonta varmistetaan uudelleen.
- Mainin ja backendin välinen yksityinen portti välittää vain valmiiksi
  vahvistetun pilvilukukyvyn Work Reportsin käyttötapaukselle.
  Käyttöönottonäkymälle annetaan näytettävät yritysnimet. Main omistaa
  varsinaisen sidonnan, lineagen ja tokenit.

Mainin paikallinen v1-asetus on työtilan runtime-juuren
`settings/work-report-workspace-binding-v1.json`. Se sisältää paikallisen ja
pilvipään tunnisteet sekä uuden revision jokaiselle vahvistukselle. Main
tarkistaa käynnissä olevan operaation revision ja valmiin runtimen uudelleen
ennen käyttöä. Sidonnan vaihto tai poisto mitätöi aiemman tarkistuksen myös
saman runtime-sukupolven aikana. Keskeneräinen asetuksen julkaisu estää
sidonnan käytön. Asetus ja sen julkaisun tilapäistiedostot jäävät
business-backupin ulkopuolelle.
Main sulkee sidonnan tarkistuksen, kun nykyinen runtime alkaa valmistella
työtilan vaihtoa, palautusta tai sulkemista. Käyttövalmis runtime lukee ja
tarkistaa sidonnan uudelleen käynnistyessään.

Ehdotettu pilven tarkistusoperaatio on bodyton
`GET /v1/office/report-access`, ilman yritysvalitsinta tai querya.
Se käyttää samoja tunnistus-, jäsenyys-, oikeus- ja käyttörajoja kuin
toimiston raporttiluku. Enintään 4 KiB:n, no-store-vastaus välittää
yksityiselle istuntosovittimelle version, lähdeympäristön, Firebase-projektin,
UID:n, pilviyrityksen ja toimiston lukukyvyn.
Main vertaa niitä odotettuun istuntoon ja hyväksyttyyn sidontaan.
Tarkistusoperaatio vahvistaa pilvipään. Se ei vahvista paikallista
paria ylläpidon puolesta.

Jos desktopissa on työtilat A ja B ja pilotin pilviyritys on sidottu A:han, työntekijän raportin voi hakea ja avata A:ssa. B:n avaaminen ei muuta raportin vastaanottajaa. Ilman B:lle kuuluvaa hyväksyttyä sidontaa ja lukuoikeutta pilvihaku estyy. Paikallinen yritysvalinta tai Oma yritys -asetusten nimi ei julkaise yritystä työntekijälle.

**Desktopin yritysvalinta.** Rekisterin v2 sallii valmiita työtiloja,
vaikka `activeWorkspaceId` on `null`. Tässä tilassa desktop näyttää
EKYn yritysvalinnan. Raporttien sidonta, pilvioikeuden tarkistus, haku ja
SQLite-tuonti voivat alkaa vasta, kun main on avannut valitun työtilan
ja sen käyttövalmis runtime on vahvistettu. Oikeaa kohdetta ei päätellä
ensimmäisestä tai viimeksi käytetystä yrityksestä. Epäselvä rekisteri
tai keskeneräinen palautus käsitellään EKYn omassa palautuspolussa.
Android voi sillä välin lähettää raportin pilviyritykselle normaalisti.

Jokainen hakusivu vastaa samaa sidontaa. Juuri ennen paikallista
transaktiota backend varmistaa yrityksen, aktiivisen runtimen ja
kirjoitusvaltuuden. Vaihto, uloskirjautuminen, palautus ja havaittu
oikeuden menetys mitätöivät vanhat haut sekä tokenin uusinnan tulokset.
[Paikallisen vastaanoton elinkaari](reception.md#ennen-paikallista-kirjoitusta)

## Istunnon elinkaari ja virheet

Säilyvä Firebase-istunto uusiutuu sovittimen kautta.
Desktop suojaa refresh tokenin safeStoragella. Android käyttää
Firebase Auth -sovitinta. ID-tokenit, refresh tokenit ja jonon
konteksti pysyvät niille jo sovituilla rajoilla.

| Palvelimen varmistama tilanne | Hyväksytty vastaus ja käsittely |
| --- | --- |
| Puuttuva, virheellinen tai vanhentunut ID-token | 401 / `unauthorized`. Toimiston haussa sovelletaan jo hyväksyttyä yhtä rajattua uusintaa. |
| Todettu peruttu istunto | 401 / `session_revoked`. Estä tämän istunnon käyttö ja pyydä uusi kirjautuminen. |
| Todettu deaktivoitu Auth-käyttäjä | 401 / `user_disabled`. Estä uusinta ja ohjaa ylläpitoon. |
| Todettu poistettu Auth-käyttäjä | 401 / `user_unavailable`. Estä vanhan istunnon käyttö ja ohjaa ylläpitoon. |
| Puuttuva hyväksyntä, jäsenyys tai oikeus | 403 / `forbidden`. Estä operaatio. Ei automaattista kirjautumissilmukkaa. |
| Tunnistus-, jäsenyys- tai rajoituspalvelun häiriö | 503 / `service_unavailable`. Säilytä suojattu istunto ja paikallinen data. |
| Todettu käyttörajan ylitys | 429 / `rate_limited`. Odota rajatun Retry-After-ohjeen mukaan. |

Koodit `session_revoked`, `user_disabled` ja `user_unavailable` on
hyväksytty nykyiseen pilvivirhekuoreen tämän paketin kanssa.
Suljettu HTTP–koodi-muunnos ja suomenkielinen palaute toteutetaan
sovittimiin; niiden kytkentä todennetaan testeillä.
Todennettu `auth/user-not-found` käyttäjän voimassaolon tarkistuksessa
luokitellaan poistuneeksi käyttäjäksi. SDK:n verkkovirhe tai palvelun
käyttöoikeusvika luokitellaan palveluhäiriöksi.
[Firebase Admin -virheluokat](https://firebase.google.com/docs/auth/admin/errors)

Tuntematon 401 ei yksin todista perumista.
[Toimiston haun hyväksytty uusinta](read-api.md#virheet-ja-käyttäjän-seuraava-toimi)

Paikallinen uloskirjautuminen hylkää tämän laitesidonnan tokenit ja
odottavat tulokset. Palvelimella tehty UID:n istuntojen peruminen
voi vaikuttaa saman käyttäjän kaikkiin laitteisiin.
Jäsenyyden sulku estää seuraavan uuden tarkistuksen.
Jo hyväksytty pyyntö ja myöhemmin alkanut peruminen voivat limittyä.
Paikallisen commitin ja pilven perumisen välille ei ole yhteistä
atomista rajaa. Jo tuodut raportit säilyvät.

Desktopin selaimessa tapahtuvan kirjautumisyrityksen hyväksytty aikaraja
on viisi minuuttia. Callback saa aloittaa koodinvaihdon kerran.
Tokeninvaihdon kokonaisaikaraja on 30 sekuntia ja sen vastauskatto
64 KiB ennen koko sisällön puskurointia. Molempien tokenpalvelujen
kutsut sisältyvät samaan aikaan. Callbackin otsake- ja request-target-
katto on kumpikin 8 KiB ja yhden pyynnön lukuaika viisi sekuntia.
Menetelmä on GET, body torjutaan, ja sulku mitätöi myöhäiset tulokset.
Validatorin sekä SDK:n käytännön yhteensopivuus todennetaan
[rajatussa kirjautumiskokeessa](desktop-cloud-session.md#kokeen-hyväksymisehdot-ja-avoimet-päätökset).

## Palvelimen käyttörajat

Luvut ovat hyväksytty ensiversion mitoitus pienen yrityksen käyttöön.
Ne korvaavat aiemman 500 lukupyynnön minuuttiehdotuksen.
Pienemmät rajat ja desktopin tahdistus on hyväksytty yhdessä.
Toimivuus todennetaan suurimman sovitun aineiston hakukokeella.

| Operaatioryhmä | UID ja yritys | Yritys yhteensä |
| --- | --- | --- |
| Raporttien luku sekä toimiston pääsyn tarkistus | 60 pyyntöä/min ja 600 pyyntöä/h | 120 pyyntöä/min ja 1 200 pyyntöä/h |
| Työntekijän lähetys, myös saman raportin uusinta | 10 pyyntöä/min ja 60 pyyntöä/h | 20 pyyntöä/min ja 120 pyyntöä/h |
| Uuden raporttitunnisteen ensimmäinen tallennus | 20 raporttia/UTC-vuorokausi | 40 raporttia/UTC-vuorokausi |

Desktopin yksityinen pilviadapteri sallii raporttilukujen aloitukset
vähintään **1 250 ms:n välein** monotonisella kellolla mitattuna.
Sama paikallinen tahdistus kattaa pääsyn tarkistuksen, sivupyynnöt ja
sallitun 401-uusinnan. Myös rinnakkaiset samaa istuntosovitinta käyttävät
luvut kulkevat tämän rajan kautta. Odotus katkeaa perumisessa,
uloskirjautumisessa tai runtimen sulussa ennen seuraavan kutsun aloitusta.

Väli mitataan kutsujen aloitusten välillä. Edellisen sivun verkko- ja
käsittelyaika lasketaan mukaan, joten 1 250 ms ei ole jokaisen valmiin
sivun jälkeen lisättävä odotus. Odotus kuluttaa nykyistä sivuyrityksen
aikaa ja koko kierroksen 15 minuutin budjettia.
[Hyväksytyt hakurajat](read-api.md#hyväksytyt-haun-aika--ja-määrärajat)
ja 429:ään pysähtyminen säilyvät. Muiden laitteiden tai aiempien hakujen
kuluttama yhteinen budjetti voi silti päättää kierroksen 429:ään.

Laskennalliset esimerkit olettavat kokorajaan mahtuvat raportit

- 100 pientä raporttia tarvitsee noin 5–6 raporttisivupyyntöä.
- 300 pientä raporttia tarvitsee noin 15–16 raporttisivupyyntöä.
- 400 raportti-GETiä ja yksi pääsyn tarkistus jättävät aloitusten väliin
  vähintään 500 sekuntia eli 8 minuuttia 20 sekuntia.
- 1 000 enimmäiskokoista raporttia tarvitsee noin 334 sisältösivua,
  jos sivulle mahtuu kolme. Pääsyn tarkistuksesta viimeisen sivun
  aloitukseen kertyy vähintään noin seitsemän minuuttia.

Viimeisen vastauksen vastaanotto ja tallennus kuluttavat lisäksi aikaa.
Esimerkkien vähimmäisvälit eivät ole suorituskykymittauksia.
Androidin omien raporttien sivutuksen, lähetysjonon tahdistuksen ja
odotetun yrityksen tarkistuksen [sopimus on hyväksytty kohdassa 3](android-delivery.md).
Yritysehto ei muuta palvelimen johtamaa valtuutusta.

Saman UID:n kaikki laitteet ja saman ryhmän reitit jakavat
käyttäjäbudjetin. Yrityksen kaikki hyväksytyt käyttäjät jakavat lisäksi
yritysbudjetin. Työntekijän ja toimiston luvut kuuluvat lukuryhmään.
Rajat johdetaan vahvistetusta UID:stä, yrityksestä ja reittiryhmästä.
Asiakas ei luo laskuriavaimia tai vaihda ryhmää.
Ensimmäinen pyynnönkäyttörajan varaus kulutetaan myös silloin, kun
myöhempi sisältövalidointi tai raporttioperaatio epäonnistuu.
Uuden raportin päiväbudjetti kulutetaan vain sen ensimmäisessä
vahvistetussa tallennuksessa. Kadonnut kuittaus ei kuluta sitä uudelleen.

Paikallisen releen lähetys ja molemmat raporttiluvut käyttävät Firestoren transaktioilla päivitettäviä
UTC-minuutti-, tunti- ja vuorokausi-ikkunoita. UID-/yritysrajat tarkistetaan
ja varataan yhdessä, jotta kaksi instanssia ei ylitä yhteistä laskuria.
Palvelimen tarkistushetki valitsee ikkunan. Kiinteän ikkunan rajan
molemmin puolin voi tulla kahden ikkunan sallima pyyntösarja.
Toistonestomerkintä ja uuden raportin päiväbudjetti osallistuvat samaan
raportinluontitransaktioon.
[Firestoren transaktiot](https://firebase.google.com/docs/firestore/manage-data/transactions)

Molemmat pääsyn tarkistusreitit käyttävät samaa lukukiintiötä raporttisivujen kanssa. Pilotti todentaa erikseen desktopin tahdistuksen,
Androidin jonon uusinnan ja haun suurimmalla sovitulla aineistolla.
[Releen emulaattorikokeet](../../../apps/work-report-relay/README.md)

Laskurit ovat sisäistä käyttötilaa. Niiden palvelimen asettama TTL on
48 tuntia ikkunan päättymisestä. Uuden ikkunan puuttuva laskuri
alustetaan transaktiossa. Olemassa olevaa aktiivista laskuria ei
nollata tai poisteta ennen ikkunan päättymistä. Laskurin vioittuminen
käsitellään palveluhäiriönä. Viivästynyt TTL-poisto ei jatka vanhaa budjettia.
Jos pyyntövarauksen vahvistus katoaa, palvelin palauttaa
`503 service_unavailable`. Uusi asiakkaan pyyntö tekee oman varauksensa.
429 palauttaa kokonaislukuisen Retry-After-arvon 1–3 600 sekuntia
kaikkien ylitettyjen ikkunoiden vapautumisen mukaan.
Vuorokausirajan Retry-After voi olla enintään 86 400 sekuntia.
Toimiston haku pysähtyy hyväksytyn mallin mukaan 429:ään,
ja Androidin jono säilyy myöhemmin tehtävää uusintaa varten.

Hyväksytty lähtömitoitus on minInstances 0, maxInstances 2 ja concurrency 4
jokaista julkaistua raporttipalvelun HTTP-funktiota kohden.
CPU-asetus sovitetaan Googlen vähintään yhden täyden CPU:n
samanaikaisuusvaatimukseen. Sovelluksen sisäinen pyyntöbudjetti on
15 sekuntia ja funktion timeout 30 sekuntia.
Sovittimien kutsut ja Firestore-transaktion uusinnat noudattavat
samaa jäljellä olevaa määräaikaa. Jo lähetetyn kirjoituksen epäselvä
tulos selvitetään saman raporttitunnisteen uusinnalla.
[Functionsien skaalaus ja samanaikaisuus](https://firebase.google.com/docs/functions/manage-functions#control_scaling_behavior)

HTTP-reunan muoto- ja kokotarkistukset tehdään ennen kalliita
jatko-operaatioita siinä vaiheessa, jossa valittu Functions-runtime
antaa niihin pääsyn. Ennen handleria tapahtuva alustan bodyn
puskurointi ja parsinta tarkistetaan kokeessa.
Tuntematon UID tai virheellinen token ei luo uusia Firestore-laskureita.
IP-osoitetta ei oteta asiakkaan antamasta otsakkeesta.

Sovelluksen laskuri ei rajoita ennen tunnistusta alustalle tulevaa
kuormaa. MaxInstances hillitsee skaalausta, ja Google Cloudin
budjettihälytys ilmoittaa käytöstä. Hälytysbudjetti ei automaattisesti
katkaise kulutusta. Nämä rajat eivät lupaa täydellistä palveluneston
torjuntaa. Pilotin häiriömenettely nimeää seurannan vastuuhenkilön
ja tavan sulkea palvelun käyttö havaittuun väärinkäyttöön.
Jos käyttöönotto vaatii ennen tunnistusta toimivan IP-rajoituksen,
Load Balancer / Cloud Armor arvioidaan omana päätöksenään ja suoran
palveluosoitteen ohitus estetään.
[Budjettihälytysten toiminta](https://docs.cloud.google.com/billing/docs/how-to/budgets) ·
[Cloud Armor ja serverless-reitti](https://docs.cloud.google.com/armor/docs/integrating-cloud-armor#cloud_armor_with_cloud_run_app_engine_or_cloud_run_functions)

## Kursorin suojaus ja diagnostiikan näyttö

Tähän päätöspakettiin kuuluu myös
[kursorin eheys, sidonta ja elinkaari](cloud-read-integrity.md#kursorin-eheys-sidonta-ja-elinkaari)
sekä sen siirtäminen rajattuna otsakkeena. Tarkka HMAC-muoto,
512 ASCII-merkin katto, muuttumaton 16 minuutin määräaika ja
avainkierto omistetaan kyseisessä suunnitelmassa.

Ylläpidon jäsenyys- ja sidontamuutosten audit on rajattu
valtuutettuun ylläpitoon. Se sisältää vahvistetun tekijän, kohteen,
ajan, muutostyypin ja suljetun oikeusjoukon muutoksen.
Tekninen loki käyttää käyttötapausta, turvallista syykoodia,
vaihetta ja sallittua teknistä korrelaatiota.
Token, UID, yritys, lineage, raporttitunniste ja sisältö pysyvät
teknisten lokien, Diagnosticsin ja tukipaketin ulkopuolella.
Pilotissa ylläpitäjä saa yhden ilmoituksen, kun raporttireiteillä kertyy
yhteensä **vähintään viisi turvallisuushylkäystä kymmenen minuutin aikana**.
Yksi pyyntö lasketaan kerran. Syitä ovat esimerkiksi virheellinen
tunniste, käyttöoikeuden puuttuminen ja Androidin App Check -esto.
Tavanomainen tunnisteen vanheneminen ja kirjautumisen normaali uusinta
jäävät laskurista pois. Saman jatkuvan tilanteen aikana hälytystä ei
lähetetä toistuvasti. Kynnys koskee ilmoitusta ylläpitäjälle.
Oikeudeton pyyntö estetään ensimmäisestä yrityksestä alkaen.
Seuranta käyttää rajattuja syyryhmiä ja laskureita.
Valtuutetun toimistohaun tili, yritys, aika ja palautetun sivun
raporttimäärä kuuluvat erilliseen [pilvihaun lukuauditiin](quality-and-testing.md#toimiston-pilvihaun-lukuaudit).
Tarkat tapahtumanimet ja projektiot viimeistellään yhteisessä katalogissa.
[Diagnostiikan omistava suunnitelma](quality-and-testing.md)

Tulevan hyväksyntänäytön pitää kattaa vähintään

- suljettu rekisteröityminen, kaksi hyväksyttyä tiliä sekä kolmannen
  tilin lisääminen ylläpidossa ilman sovellusjulkaisua
- työntekijän ja toimiston jokainen sallittu ja estetty operaatio,
  toisen yrityksen ja saman yrityksen toisen työntekijän raportti
- istunnon peruminen, deaktivointi, jäsenyysmuutos ja Auth-häiriö
  sekä kirjautumisen, uusinnan ja jonon oikea käyttäjäpalaute
- kaksi synteettistä työtilaa, joista myöhemmin luotu vahvistetaan pilotin vastaanottajaksi. Raportti saapuu vain siihen. Ensimmäisenä luodun työtilan avaaminen tai sidonnan puuttuminen ei ohjaa raporttia uudelleen
- v2-rekisterissä on nämä työtilat ilman aktiivista valintaa. Desktop
  ei kutsu raporttipalvelua eikä tuo mitään ennen valintaa. Avaa ensin
  sitomaton ja sitten sidottu yritys ja todenna tuonti vain jälkimmäiseen.
  Jos valinta poistuu kesken haun, vanha vastaus ei käynnistä uutta
  kirjoitusta. Aiemmat vahvistetut tuonnit säilyvät alkuperäisessä työtilassa.
- väärä ensisidonta, myöhäinen vastaus, työtilan vaihto, uloskirjautuminen
  sekä palautuksen jälkeinen sidonnan tarkistus
- usean Functions-instanssin samanaikaiset käyttövaraukset, rajahetket,
  palvelimen kellon käyttö, laskurihäiriö ja eri reittien yhteinen budjetti
- 1 250 ms:n aloitusväli nopealla ja hitaalla vastauksella, odotuksen
  peruminen ja sen kuuluminen sivun sekä kierroksen aikabudjetteihin
- yksi enimmäiskokoinen, 1 000 raportin hakukierros sekä useampi
  tavallinen haku ja työntekijän jonon purku sovituissa käyttörajoissa
- paketoidun desktopin Google → Firebase -koe ja allekirjoitetun APK:n
  App Check myös istunnon uusinnassa
- teknisten koodien, suomenkielisen palautteen, lokien,
  Diagnosticsin ja tukipaketin koko kytkentä hyväksytyn projektion mukaan.

Lähteet tarkistettu 17.11.2026. Suunnitelma perustuu dokumenttien ja
virallisten palveluohjeiden arviointiin.
