# Työraporttien frontend ja Electron-desktop

**Rakenne-ehdotus 17.11.2026. Ei toteutusta.**
Tämä dokumentti tarkentaa hyväksyttyjen käyttöpolkujen tekniset omistajat.
Tiedostonimet ja elinkaarikytkennät ovat ehdotuksia, eivät uusi toteutuslupa.
[Kohdan 5 hyväksytty sopimus](desktop-views-and-lifecycle.md) omistaa nyt näkymätilan,
autosaven, myöhäisen tallennuksen sulun ja yhteisen poistumisjärjestyksen.
Alla oleva rakenne ei toteuta niitä itsestään.
[Moduuli ja desktop](module-and-desktop.md) omistaa käyttötavan,
[paikallinen tietomalli](local-data-and-module.md) backendin ja SQLiten
ja [laatusuunnitelma](quality-and-testing.md#turvallisuusrajat-ja-niiden-todentaminen)
ketjun suojausten todentamisen.

Noudata [webin rakennetta](../web-frontend-structure.md),
[UI-periaatteita](../../design/ui-principles.md),
[API-clientin ohjetta](../../../packages/api-client/AGENTS.md) ja
[desktopin ohjetta](../../../apps/desktop/AGENTS.md) lukureitteineen.
Työraportit on yksi liiketoimintamoduuli, jolla on oma backend-moduuli,
web-feature ja API-clientin sopimus. Electron käyttää samaa web-käyttöliittymää.

## Käyttöliittymän rakenne-ehdotus

Alla olevat polut ovat suhteessa sovellusjuureen. Kansio ja tiedosto
syntyy vasta vastaavan toteutuspalan tarpeeseen.

```text
apps/web/src/features/workReports/
  WorkReportsPage.ts
  components/
    WorkReportsWorkspace.tsx
    WorkReportDetail.tsx
    WorkReportEditor.tsx
    WorkReportOriginal.tsx
  list/
    WorkReportList.tsx
  form/
  hooks/
  state/

packages/api-client/src/workReports/
  read/
  save/
  reception/
  pdf/
```

| Omistaja | Vastuu |
| --- | --- |
| `WorkReportsPage.ts` | Julkinen re-export näkymälle ja tarvittaville prop-tyypeille. App ei importtaa featuren sisäosia. |
| `WorkReportsWorkspace.tsx` | Featuren lista-, katselu-, muokkaus- ja alkuperäisnäkymän kokoaminen. Ei omaa yleistä routeria. |
| `list/` | Raportin omat taulukkosarakkeet, esitysmuunnokset ja listaohjaimet. Yhteinen haku/suodatin sekä ryhmien omat sivu- ja lajittelutilat sovitun listamallin mukaan. |
| `WorkReportDetail.tsx` | Tallennetun kokonaisen sisältöversion katselu, alkuperäinen työntekijäviesti, toimiston lisätiedot ja erillinen käsittelymerkintä. |
| `WorkReportEditor.tsx` ja `form/` | Sisältömuokkaus, keskeneräinen syöte, kenttäpalaute, hydraatio ja puhtaat muunnokset HTTP-pyynnöksi. Palvelin tarkistaa lopullisen kelpoisuuden. |
| `WorkReportOriginal.tsx` | Erillinen vain luku -haku. Paluu säilyttää aiemman syötteen, fokuksen ja vierityksen hyväksytyn sopimuksen mukaisesti. |
| `hooks/` | Client-kutsujen ohjaus: lataus, autosave ja vastaanoton tilakysely. Ei suoraa Firebase-, SQLite- tai Electron-kutsua. |
| `state/` | Näkymätila, keskeneräinen syöte, lähetetty muuttumaton pyyntö sekä vahvistetut revisiot. Epäselvä tallennus on oma tilansa. |
| API-clientin `read/`, `save/`, `reception/`, `pdf/` | Käyttötapauskohtaiset HTTP-kutsut, tyypit, serialisointi ja vastausten tarkistus. Tarkka tiedostojako päätetään palan koon mukaan. |

Komponentin CSS Module sekä yksikkö-/komponenttitesti sijaitsevat
omistavan tiedoston vieressä. Suomenkieliset tekstit kuuluvat nykyiseen
i18n-karttaan. Globaali CSS ja `packages/ui` eivät laajene tätä varten.
Erillistä lomake-, tila-, router- tai HTTP-kirjastoa ei oteta käyttöön.

[Laskutuksen yhteisten listaohjainten](../../../apps/web/src/shared/invoiceList/index.ts)
uudelleenkäyttö arvioidaan ensin. Raporttitaulukolla on omat sarakkeensa:
laskun summa-, eräpäivä- tai tilasääntöjä ei siirretä mukana.
Toisen featuren hookit, komponentit ja CSS-moduulit pysyvät sen sisäisinä.
[Laskulistaa vastaava hyväksytty käyttötapa](module-and-desktop.md#listan-suodatus-ja-version-näyttäminen)
ei tarkoita koko laskutusfeaturen kopiointia.

## Pyynnön kulku ja nykyiset kytkentäkohdat

```text
Work Reports -näkymä
  -> API-clientin rajattu Work Reports -operaatio
    -> mainin validoima paikallinen transport
      -> backendin session- ja ActorContext-tarkistus
        -> Work Reports -käyttötapaus
          -> moduulin SQLite-portti tai valtuutettu pilvilukuportti
```

Tavallinen paikallinen luku, tallennus ja vastaanoton käynnistys kulkevat
API-clientin kautta. Pilvihaku on paikallisesti kirjoittava käyttötapaus,
vaikka pilveen tehdään vain luku. UI ei valitse pilven URL:ia, tokenia,
yritysoikeutta tai SQLite-tiedostoa.

| Nykyinen kytkentä | Työraporttien rajattu lisäys |
| --- | --- |
| [App.tsx](../../../apps/web/src/app/App.tsx), [appNavigation.ts](../../../apps/web/src/app/appNavigation.ts), [Sidebar.tsx](../../../apps/web/src/layout/Sidebar.tsx) | Julkinen feature-entrypoint ja Työraportit-päämoduuli. Sisäiset näkymäsiirtymät pysyvät featuressa. |
| [fi.ts](../../../apps/web/src/i18n/fi.ts) | Moduulin suomenkieliset tekstit ja suljettujen virhekoodien turvallinen esitys. |
| [client.ts](../../../packages/api-client/src/client.ts) ja [index.ts](../../../packages/api-client/src/index.ts) | Rajattu Work Reports -client ja sen julkiset tyypit. |
| [developmentBackendProxy.ts](../../../apps/web/src/app/developmentBackendProxy.ts) | Selainkehityksen täsmälliset paikalliset reitit; kehitysprofiili säilyy erillisenä. |
| [protocolPolicy.ts](../../../apps/desktop/src/main/protocolPolicy.ts) ja [applicationProtocol.ts](../../../apps/desktop/src/main/applicationProtocol.ts) | Sallitut metodi–polkuparit, tavurajat, aktiivisen runtimen hyväksyntä ja mainin lisäämä yksityinen session. Ei yleistä `/work-reports/*`-ohitusta. |
| [desktopBridge.ts](../../../apps/web/src/app/desktopBridge.ts), [preload](../../../apps/desktop/src/preload/index.cts) ja [desktopComposition.ts](../../../apps/desktop/src/main/desktopComposition.ts) | Vain tarvittavat nimetyt PDF- ja myöhemmin hyväksytyt kirjautumiskyvykkyydet. |

API-client erottaa [sovitut lukuvastaukset](local-read-contract.md) ja
[tallennusvastaukset](local-response-contract.md). Vastaustavut rajataan
ennen JSON-jäsennystä transportissa ja clientissä
[vastauskokosopimuksen](local-responses-and-save-errors.md) mukaan,
myös virhevastauksissa. Pelkkä Content-Length tai tarkistus valmiin
`response.json()`-kutsun jälkeen ei toteuta tätä rajaa.
Nykyistä yleistä [http.ts](../../../packages/api-client/src/http.ts)-lukijaa
ei oleteta valmiiksi tähän sopimukseen.

Tallennuksen virheellinen tai katkennut vastaus voi tarkoittaa epäselvää
committia; se selvitetään sovitulla tuloskyselyllä. Lukupyynnön virheestä
ei tehdä tallennusepäselvyyttä. Revisiot ja operaatiotunnisteet kulkevat
hyväksytyssä JSON-sopimuksessa. HTTP-otsakkeita ei lisätä pelkän teknisen yhdenmukaisuuden vuoksi.
Kohdan 5 uusi näkymäkontekstiehto on erikseen hyväksytty esiehto ennen
main-admissionia viivästyvän vanhan pyynnön estoon; se ei ole auth-token.

## Automaattitallennus ja elinkaari

[Sovittu automaattitallennus ja poistuminen](module-and-desktop.md#automaattitallennus-ja-poistuminen)
säilyvät. Sisältö, toimiston lisätiedot ja käsittelymerkintä ovat erillisiä
tallennusosia. Jokaisella osalla on oma vahvistettu revisio, yksi
keskeneräinen pyyntö ja sen jälkeen odottava uusin syöte. Tallennuskuittaus
ei saa merkitä uudempaa kirjoitettua tekstiä tallennetuksi.

Pyyntö sidotaan raporttiin, aktiivisen työtilaruntimen elinkaareen ja
pyyntöjärjestykseen. Vanha luku-, tallennus-, vastaanotto- tai PDF-tulos
ei saa päivittyä uuteen työtilaan. `AbortController` voi katkaista
odotuksen; se ei todista palvelimen kirjoituksen peruuntuneen.

**Kytkentäehdotus:** feature tarjoaa sovelluksen navigaatio- ja
elinkaariomistajalle pienen asynkronisen poistumistarkistuksen.
Se tyhjentää kelvollisen tallennusjonon ja selvittää epäselvän tuloksen
ennen hallittua poistumista. Virhe säilyttää syötteen ja sovitun
käyttäjäpalautteen. Hylkäys koskee vain tallentamattomia muutoksia.
[Kohdan 5 sopimus](desktop-views-and-lifecycle.md#hallittu-sulku-työtilan-vaihto-ja-ylläpito)
nimeää hyväksytyn rajapinnan ja järjestyksen. Toteutuksen näyttö on vielä tekemättä.

Nykyinen [AppLayout](../../../apps/web/src/layout/AppLayout.tsx) kytkee
työtilanhallinnan erikseen päämoduulin navigaatiosta.
[desktopBeforeQuit](../../../apps/desktop/src/main/desktopBeforeQuit.ts) ja
[backendRequestQuiescence](../../../apps/desktop/src/main/backendRequestQuiescence.ts)
hoitavat runtimen sulkua ja jo vastaanotettuja pyyntöjä. Niiden olemassaolo
ei todista rendererin vielä ajastamattoman tai epäselvän tallennuksen
säilymistä. UI:n poistumissopimus ja backendin kirjoitusvaltuuden sulku
tarvitsevat molemmat kytkennän. Moduuli ei rakenna omaa backup-, restore-
tai prosessienhallintaa.

## Electronin rajatut vastuut

[PDF-suunnitelma](pdf-and-print.md) omistaa sisältöhetken, tallennuksen
varmistuksen ja saman PDF-tavukopion käytön katselussa, tulostuksessa
ja viennissä. Sen main-koodi sijoitetaan nykyiseen
[desktopin pdf-alueeseen](../../../apps/desktop/src/pdf).
Backendin raporttikohtainen PDFKit-renderöinti pysyy Work Reportsin
infrastructure-kerroksessa. Electron main ei avaa SQLitea.

App antaa featurelle nimetyt PDF-toiminnot propseina. Syötteenä ovat vain
hyväksytyt tunnisteet ja versiot; ei HTML:ää, PDF:n mielivaltaisia tavuja,
polkua tai ulkoista URL:ia. Main tarkistaa lähettävän ikkunan, pääframen,
originin, rakenteen ja aktiivisen työtilan myös odotusten jälkeen.
Main omistaa esikatseluikkunan ja natiivin vientidialogin. Tarkan
esikatselukahvan, resurssibudjetin ja elinkaaren sopimus on vielä avoin.

[Google-kirjautumisen](module-and-desktop.md#google-kirjautuminen-ja-istunnon-säilytys)
sovitin kuuluu yleiseen identiteetti-/runtime-rajaan.
[Desktopin ensiversio](app-check.md#desktopin-hyväksytty-ensiversio)
ei sisällä omaa laitetodiste- tai App Check -provideria. Raporttifeature saa turvallisen
tilan ja nimetyn toiminnon, ei tokenia tai raakaa auth-SDK:ta.
Tämä rakenne ei ratkaise desktopin vielä avointa kirjautumiskulun koetta.

Raporttiteksti näytetään Reactin tavallisena tekstinä rivinvaihdot säilyttäen.
Siitä ei muodosteta suoritettavaa HTML:ää, JavaScriptiä tai automaattisesti
avattavia linkkejä. Sama koskee listan, alkuperäisen ja virheen tekstejä.
CSP, sandbox, context isolation, Node-integraation esto ja rajattu IPC
säilyvät [ADR-0007:n](../../decisions/ADR-0007-local-desktop-shell-and-session-bootstrap.md)
mukaisina. Sender-tarkistus torjuu väärän ikkunan tai framen, mutta ei yksin
torju haittakoodia jo sallitussa rendererissä. Siksi sisältösuojaus,
rajattu kyvykkyys ja backendin valtuutus tarvitaan rinnakkain.

## Jäljellä olevat päätökset ja näyttö

Ennen kutakin toteutuspalaa viimeistellään:

- tarkat tiedostot ja julkiset prop-/HTTP-/PDF-sopimukset
- autosaven, navigoinnin, työtilan vaihdon ja sulun yhteinen järjestys
- Google/Firebase-istunnon, perumisen ja hyväksytyn toimiston lukurajauksen toteutussopimus
- moduulin tapahtumat ja turvallinen virhepalaute nykyiseen diagnostiikkaketjuun.

[Laatusuunnitelma](quality-and-testing.md) omistaa testitasot ja
[turvallisuuden todentamisen](quality-and-testing.md#turvallisuusrajat-ja-niiden-todentaminen).
Testit kattavat myös vanhan vastauksen, epäselvän commitin, väärän
työtilan, haitallisen raporttitekstin ja liian suuren vastauksen.
Olemassa olevan laskutus- tai desktop-koodin lukeminen on rakennehavainto,
ei näyttö toteutetusta raporttifeaturesta. Tässä vaiheessa ei luoda
sovellus-, migraatio- tai testikoodia eikä uusia riippuvuuksia.
