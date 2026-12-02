# Desktopin näkymät, tallennus ja elinkaari

**Kohta 5 hyväksytty 17.11.2026. Ei toteutusta.**
[SQLite ja palautus](desktop-storage-and-recovery.md) on hyväksytty.
Tämä hyväksytty sopimus tarkentaa jo sovitut lista-, katselu-, muokkaus-, alkuperäis-,
autosave- ja hakupolut yhdeksi toteutussopimukseksi.
[Frontendin rakenne](frontend-and-desktop.md) omistaa tiedostojen ja kerrosten
jaon. Yhteinen runtime omistaa työtilan, prosessit, backupin ja palautuksen.

Raporttisisältö tai henkilön nimi on aineistoa. Se ei anna SQL-, HTML-,
komento-, polku- tai käyttäjävaltuutta. API-client, paikallinen transport ja
backend tarkistavat omat rajansa. Tämä ei lisää UI-, router-, lomake-,
tila- tai HTTP-kirjastoa.

## Näkymät ja omistettu käyttöliittymätila

| Näkymä | Hyväksytty toiminta |
| --- | --- |
| Lista | Käsittelemättömät ja Käsitellyt omina osioinaan, haku ja Kaikki-suodatin sekä kummankin ryhmän lajittelu/sivutus. Avaaminen lukee vain SQLiteä. |
| Katselu | Yksi kokonainen näkyvä sisältöversio, työntekijän alkuperäinen viesti, erilliset Toimiston lisätiedot ja käsittelymerkintä. |
| Muokkaus | Nimi/kohde, päiväkirjaukset ja tarvikkeet. Kirjaus saa puuttuvan päivän hyväksytyllä työversiosäännöllä. Lisätiedot käyttävät omaa tallennusosaansa. |
| Alkuperäinen | Vain luku; sama muokkaussessio jää taustalle jonotuksineen, fokuksineen ja vierityksineen. |
| Pilvihaun palaute | Rekisteröidyn backend-operaation tila ja varmennetut määrät. Se ei ole listan tai editorin oma verkkohaku. |

Hyväksytyt listan sarakkeet ovat raportin nimi, kohde, Saapunut pilveen
ja Käsittelytila. Sisältökorjattu raportti näyttää nimen yhteydessä
**Toimiston työversio** -merkinnän nykyisestä contentSource-kentästä.
Lisätietojen olemassaolo näytetään avatussa raportissa, ei uudella
listakentällä tai jokaisen listarivin erillisellä avauspyynnöllä.
Sarakkeet ja ohjaimet seuraavat laskulistan visuaalista mallia ja
käyttävät sen aidosti jaettuja esitysohjaimia niiden julkisesta rajasta.

Work Reports omistaa yhden controllerin aktiivista näkymäkontekstia kohti.
Kun EKY avautuu yritysvalintaan ilman aktiivista työtilaa, sovellus
odottaa yrityksen avaamista ennen Työraportit-näkymän luontia.
[Pilvihaun ja vastaanoton yritysehto](cloud-access-and-limits.md#desktopin-yrityssidonta)
tarkistetaan myös mainissa ja backendissä.
App luo sen featuren julkisen entrypointin kautta ja omistaa vain eliniän.
Controllerin sisäinen reducer, lomake ja hookit pysyvät featuressa;
App ei importtaa niitä. Näkymän unmount ei hävitä ratkaisemattoman
tallennuksen jäädytettyä pyyntöä. Yksi raporttieditori on aktiivinen kerrallaan.
Ratkaisematon editori estää vaihtamisen toiseen raporttiin samoin kuin
muun hallitun poistumisen.

Erota backendin runtime, raportin muokkaussessio ja UI-havaitsija.
Uudelleenavaus vaihtaa havaitsijasukupolven, mutta ei backendin hakua.
Työtilan vaihto, palautus tai runtime-restart vaihtaa varsinaisen
kontekstin myös samalla companyId:llä. Vanha syöte ei siirry uuteen
työtilaan; ratkaisematon poistuminen estetään ennen vanhan tilan hävittämistä.
Tallentamaton syöte pysyy muistissa, ei rendererin levyvarastossa tai backupissa.

Listan ohjainvalinnat säilyvät saman kontekstin raporttiin ja takaisin
siirryttäessä. Vanha konteksti suljetaan ja sen näkyvät tiedot tyhjennetään
ennen uuden työtilan esittämistä.

## Kolmen tallennusosan käyttö

Sisältö, toimiston lisätiedot ja käsittelytila säilyttävät erikseen
vahvistetun arvon/revision, nykyisen syötteen, yhden jäädytetyn
ratkaisemattoman pyynnön ja sen aikana syntyvän uusimman syötteen.
Hydraatio ja pelkkä avaus eivät kirjoita mitään.

**Hyväksytty ajastus on 1 800 ms** kelvollisen sisältö- tai lisätietomuutoksen
kirjoitustauosta, laskuluonnoksen nykyisen käytännön mukaisesti.
Työraportti omistaa oman ajastimensa eikä importtaa laskutuksen hookia.
Käsittelymerkinnän nimenomainen komento lähtee heti; sen painike on
pois käytöstä saman tilapyynnön tai sen selvityksen aikana.
Merkintä ei tallenna muita osia sivuvaikutuksena.

Kenttävirhe säilyttää syötteen ja pysäyttää vain kyseisen tallennusosan.
Esimerkiksi keskeneräinen tuntisyöte ei estä erillisen lisätiedon tallennusta.
Tallennetun sisällön kuittaus ei kuittaa uudempaa syötettä tai toisen osan
muutoksia. **Tallennettu** tarkoittaa, että jokainen muuttunut osa vastaa
vahvistettua tilaansa eikä lähettämätöntä tai epäselvää pyyntöä ole.

Hyväksytty rivin poisto: jo tallennetun tai käyttäjän sisältöä sisältävän
kirjauksen poisto varmistetaan tekstillä **Poista kirjaus ja sen tarvikkeet?**
Tarvikerivin vastaava poisto varmistetaan myös. Uuden tyhjän rivin
voi poistaa suoraan; pelkkä uuden rivin automaattinen päiväehdotus ei
ole käyttäjän kirjoittamaa sisältöä. Hyväksytty poisto kuuluu normaaliin
sisältötallennukseen. Alkuperäistä, työversion otsikkotietuetta tai
raporttia ei poisteta. Täyttä kumoa-/muokkaushistoriaa ei lisätä.

Alkuperäisen katselu ei nollaa tai nopeuta autosavea.
Ennen katselua alkanut tallennus ja tuloksen selvitys jatkavat omaa
elinkaartaan. Paluu säilyttää myös kelvottoman välisyötteen.

## Tallennuksen odotus ja virheistä jatkaminen

Hyväksytyt asiakasrajat ovat:

- yksi PUT enintään **30 sekuntia**, tuloksen GET enintään **5 sekuntia**
- ensimmäisestä PUT-lähetyksestä enintään jo hyväksytyt **2 minuuttia**
  automaattista tuloksen selvitystä monotonisella kellolla
- epäselvän tuloksen GETit 1 / 2 / 5 / 10 sekunnin odotuksilla
  edellisen valmistuneen lukuyrityksen jälkeen, sitten 10 sekunnin välein
  jäljellä olevassa budjetissa; yksi GET kerrallaan
- budjetti sisältää alkuperäisen PUT-odotuksen ja kaikki GETit;
  uusi GET tai näkymän piilotus ei aloita aikaa alusta.

Verkkokatko, katkennut/virheellinen vastaus tai WR_SAVE_OUTCOME_UNKNOWN
ei aloita automaattista PUT-uusintaa. **Tarkista tallennus** tekee vain
uuden rajatun GET-selvityksen. Kenttävirhe, revision ristiriita ja
tekninen virhe noudattavat [hyväksyttyä virhesopimusta](local-response-contract.md).
Nykyversion luku ei korvaa syötettä tai muuta lähtörevisiota huomaamatta.

Automaattinen selvitys päättyy tekstiin **Tallennusta ei voitu varmistaa**.
Syöte ja alkuperäinen pyyntö säilyvät avoimessa editorissa.
**Hylkää tallentamattomat muutokset** toimii vain osille, joilla ei ole
aktiivista tai epäselvää kirjoitusta. Se palauttaa viimeksi vahvistetun
sisällön, ei muokkauksen alkutilaa tai työntekijän alkuperäistä.

## Myöhäisen tallennuspyynnön sulkeminen

Tämä hyväksytty rajattu sulku ratkaisee aiemmin avoimeksi jääneen tilanteen:
ensimmäinen PUT voi olla matkalla, vaikka tuloskysely ei vielä tunne sitä.

Lisää **bodyton POST /work-reports/:reportId/save-results/:mutationId/close**.
Se vaatii paikallisen vahvistetun toimijan, yrityksen, raportin ja
muokkausoikeuden; toisen toimijan kuittaus ei avaudu sulkemalla.
Kontrolli ei kirjoita raporttisisältöä tai muuta sovittuja PUT-/GET-bodyja.
UI tarjoaa erillisen **Sulje aiempi tallennus** -toiminnon;
sitä ei piiloteta Tarkista tallennus -GETin sisään.

Backendin runtime pitää sulun avaimella
runtime + company + actor + reportId + mutationId.
Sulku ja PUTin uuden writerin rekisteröinti käyttävät samaa atomista
admission-rajaa ilman niiden välistä awaitia:

1. Close varaa sulkumerkin ennen aiempien kirjoittajien odottamista.
   Myös vielä saapumaton saman tunnisteen PUT tulee näin estetyksi.
2. Jos PUT ehti ensin writeriksi, close odottaa sen todellisen
   commit-/rollback-/tulosselvityksen ratkeamisen.
3. Close itse ei kuulu saman mutationId:n odotettaviin sisältökirjoittajiin.
   Saman avaimen rinnakkaiset sulut liittyvät samaan työhön.
4. Vasta kaikkien aiempien omistettujen kirjoittajien ratkettua palautetaan
   **HTTP 200**, no-store, application/json, enintään **4 KiB**:

```json
{
  "reportId": "2b6eaa52-7b44-4ee1-9af9-1dbdbce5ac1d",
  "mutationId": "8088bc47-beb6-43f5-a11f-58277e349670",
  "closed": true
}
```

Kuittaus todistaa, ettei tällä avaimella ala uutta kirjoitusta tässä
runtimessa ja aiemmat omistetut kirjoittajat ovat ratkenneet.
Se **ei todista tekemättömyyttä, rollbackia tai nykyistä sisältöversiota**.
Lue olemassa oleva kuittaus ja nykyinen sisältö/revisio erikseen.
Vanhan täsmälleen saman pyynnön kuitin palauttaminen säilyy lukuna.
Suljettu tunniste ei saa uutta no-op-kuittausta vanhan poistuttua.

Sulun asiakasodotus on **5 sekuntia**. Aikakatkaisu tai virhe ei
todista sulkua; saman avaimen sulkupyynnön voi yrittää uudelleen.
Virhe käyttää enintään 8 KiB:n hyväksyttyä WR-virhekuorta.
Tuntematon raportti/actor-sidonta on geneerinen WR_NOT_FOUND,
muokkausoikeuden puute WR_FORBIDDEN. Uuden sulun varauksen esto käyttää
503 / WR_WRITE_UNAVAILABLE; omistetun tuloksen epäselvyys käyttää
500 / WR_SAVE_OUTCOME_UNKNOWN. Mikään näistä ei määritä aiemman PUTin tulosta.

Sulkujen hyväksytty kapasiteetti on **1 000 merkintää koko runtimea kohti**,
keskeneräiset ja valmistuneet mukaan lukien. Sama avain ei vie uutta paikkaa.
Merkkejä ei poisteta runtime-elinaikana. Täyden kapasiteetin uusi sulku
torjutaan ennen sulkulupausta; olemassa olevan sulun luku/uusinta toimii.
Rajan saavuttaminen voi estää uuden epäselvän operaation ratkaisun tässä
runtimessa. UI säilyttää epäselvyyden ja poistumissuojan; se ei käynnistä
automaattista restartia tai pakkosulkua kapasiteetin vuoksi.

Sulkutodistuksen jälkeen käyttäjä voi lukea nykytilan, ratkaista
mahdollisen ristiriidan ja jatkaa uudella mutationId:llä tai hylätä
vain tallentamattoman syötteen. Uutta PUTia tai revision vaihtoa ei tehdä
sulkukuittauksen sivuvaikutuksena. Sulkumerkit eivät ole SQLite-taulu,
business-audit tai backup-sisältö; varmistetut onnistumiskuittaukset
säilyvät niiden omalla seitsemän vuorokauden sopimuksella.

## Pyynnön näkymäkonteksti ja rajatut reitit

Pelkkä UI:n muistissa oleva konteksti ei estä ennen mainia viivästynyttä
vanhaa pyyntöä saamasta uuden runtimen sessionia.
Käytä hyväksytyn sopimuksen mukaista yhtä **ei-salaista näkymäkontekstikahvaa**.

Mainin nimetty `readWorkReportViewContext()`-kyvykkyys palauttaa
validoidulle business-pääframelle nykyisen opaque-UUIDv4:n, enintään
1 KiB:n kuorena. Se ei paljasta sisäistä runtimeId:tä tai sessionia.
Main sitoo kahvan dokumenttiin ja aktiivisen backendin generationiin.
Kahva ei ole yrityksen valitsin tai tunnistus-/kirjoitusvaltuus.

API-client jäädyttää kahvan pyynnön yhteyteen **ennen asynkronista lähetystä**
ja lähettää sen täsmälleen yhdessä `X-Eky-Work-Report-Context`-otsakkeessa.
Main vaatii kanonisen 36-merkkisen UUID:n ja vertaa sitä omaan nykyiseen
kahvaansa **ennen yksityisen runtime-sessionin lisäämistä**.
Main tarkistaa myös itse kaappaamansa runtime-/dokumenttisidonnan
odotusten jälkeen. Vanha pyyntö ei saa uutta kahvaa automaattisella uusinnalla.

Vaihtunut konteksti saa hyväksytyn **409 / WR_CONTEXT_CHANGED** -palautteen
ilman raporttikohtaista context-kaiutusta. UI kertoo työtilan muuttuneen
ja pyytää avaamaan raportin uudelleen. Tähän pyyntöön kohdistuva torjunta
ei yksin ratkaise toisen, aiemmin lähetetyn PUTin tulosta.
Virheellinen/puuttuva otsake on 400 / WR_INVALID_REQUEST.
Backend vahvistaa oikeudet edelleen omasta ActorContextista;
kahvan tunteminen ei ohita sitä.

Kahva mitätöityy toteutuneessa dokumentin/runtimen vaihdossa,
rendererin menetyksessä ja omistajan sulussa. Pelkkä vetoava close-aie
ei ole toteutunut dokumentinvaihto. Vanhan runtimen päättyessä sen
yksityinen session loppuu, joten sulkumerkkejä ei tarvita seuraavassa
runtimessa vanhojen komentojen valtuuttamiseen.

Desktop-transport omistaa bootstrapin, otsakkeen ja tarkistuksen.
Selainkehitys saa oman eksplisiittisen injektoidun kontekstisovittimensa
synteettistä kehitystä varten; se ei ole tuotantodesktopin fallback.
Mainin protokollapolitiikka ja kehitysproxy nimeävät täsmällisesti vain
[paikallisen API:n reitit](local-api.md#hyväksytty-jako-käyttötapauksiin),
`GET /work-report-fetches/current`-luvun sekä yllä hyväksytyn close-reitin.
Ei yleistä wildcard-oikeutta, polku-/URL-parametria tai SQL-pääsyä.
[PDF-reitit ja niiden oikeudet on hyväksytty kohdassa 6](pdf-preview-contract.md).

Hyväksytyt paikalliset oikeusnimet ovat `viewWorkReports`,
`manageWorkReports` ja `fetchWorkReports`.
Manage kattaa kolme paikallista tallennusta ja oman operaation sulun.
Tallennustuloksen GET vaatii viewWorkReports-oikeuden ja oman
actor-/operaatiosidonnan, ei uutta manage-muutosvaltuutta.
Pilvihaun valmistelu/start/status/cancel vaatii paikallisen luku- ja
hakukyvyn; trusted-elinkaaripysäytys toimii UI:n oikeuksista riippumatta.
Pilven office-jäsenyys ei itsessään anna näitä paikallisia oikeuksia.
Nimet lisätään suljettuun permission-platformiin vasta toteutuksessa.

## Haun seuranta ja näkymän poistuminen

Rekisteröity pilvihaku on backendin omistama työ HTTP 202:n jälkeenkin.
Näkymän piilotus/unmount lopettaa vain tilan kyselyn. Paluu tekee
yhden välittömän tunnetun/current-luvun ja jatkaa hyväksytyllä rytmillä.
Aiempi 1 s / 5 s / 5–10–30 s -hakuseurantasopimus ja sen retry-budjetti
säilyvät. Vanha havaitsija ei kelpaa samalla operationId:lläkään.

Haun valmistelun myöhäinen vastaus ei lähetä start-POSTia.
Jo lähetetty start selvitetään GETillä, ei uudella käynnistyksellä.
Haun puuttuva yhteenveto ei tarkoita tekemätöntä tuontia.
Uusien varmasti tuotujen raporttien määrä päivitetään haun aikana;
alussa ei väitetä tiedettävän pilven kaikkien uusien määrää.

Work Reportsin julkinen controller tarjoaa Appille
`prepareLeave(reason)`-tarkistuksen, jonka lopputulos on ready tai blocked.
Nimet ovat suunnittelusopimusta; palautteessa ei kulje raporttitekstiä.
Yksi siirtymäaie käsitellään kerrallaan, kohde jäädytetään.
Uudet poistumisaikeet eivät vaihda kesken odotuksen siirtymän kohdetta.
Muokkaavat ohjaimet lukitaan valmistelun ajaksi; poistumisen peruminen
palauttaa ne. Näin uuden syötteen synty ei ohita jo annettua ready-tulosta.
Kelvolliset odottavat osat tallennetaan heti ilman 1,8 s viivettä.
Virhe/ristiriita/epäselvyys säilyttää editorin, ja käyttäjä voi perua
poistumisaikeen. Sulkutoiminto on yllä kuvattu erillinen valinta.

Alkuperäisen katselu kuuluu samaan muokkaussessioon eikä ole prepareLeave.
Päämoduulin tai raportin vaihto tarvitsee sen. Kun pyyntöjä ja muutoksia
ei ole, siirtyminen ei kysy erillistä vahvistusta.

## Hallittu sulku, työtilan vaihto ja ylläpito

Hyväksytty järjestys on yhteinen navigoinnille, sovellussululle,
työtilan vaihdolle ja palautukselle:

1. App säilyttää nykyisen dokumentin ja controllerin. PrepareLeave
   ratkaisee syötteet ja keskeneräiset tallennukset ennen runtime-sulkua.
2. Main vahvistaa jatkon samalle nimetylle siirtymälle ja kontekstille.
   Renderer ei valitse toisen työtilan yritys-ID:tä tai backend-URL:ia.
3. Backendin trusted-elinkaaripolku sulkee uudet Work Reports -startit
   ja luvat sekä pyytää omistetulle haulle pysäytystä **ennen drainin odotusta**.
4. Omistettu fetch-lease kattaa sivutyön ja SQLite-tuloksen selvityksen
   HTTP 202:n yli. Pysäytys ja varauksen päättyminen eivät riipu UI:n
   cancel-POSTin pääsemisestä jo suljetun mutaatioportin läpi.
5. Nykyinen quiescence-/maintenance-ketju odottaa omistetut kirjoittajat.
   Snapshot/palautus ei aktivoi uutta kantaa, jos omistajuus tai tulos on
   epäselvä. Verkkokutsua ei pidetä SQLite-transaktion sisällä.
6. Yhteinen omistaja sulkee/korvaa runtimen, ja uusi konteksti mitätöi
   vanhan controllerin, ajastimet, luvat ja callbackit.

Tavallinen ajastettu backup-/recovery-snapshot ei poistu editorista,
suorita 120 s prepareLeaveä tai vaihda näkymäkontekstikahvaa.
Controller ja tallentamaton syöte säilyvät; snapshot sisältää vain
vahvistetun tietokantadatan. Maintenance estää uudet kirjoitukset
nykyisen omistajan mukaan ja näyttää osakohtaisen tilapäisen
WR_WRITE_UNAVAILABLE-palautteen, ei onnistunutta tallennusta.
Epäselvän aiemman kirjoituksen ratkaisu ei nollaudu tämän vuoksi.

Snapshotin maintenance pysäyttää kuitenkin tämän ensiversion omistetun
raporttihaun ennen drainia. Jo tuodut raportit säilyvät. Context-ended
voi olla ensisyy WR_FETCH_CONTEXT_ENDED vain, jos se ehti ensin voimaan;
aiempi ensisyy säilyy. Tavallinen stopped julkaistaan vasta kaikkien
omistettujen tulosten ratkettua ilman lisävirhettä. Lisävirhe tekee
failed-tuloksen hyväksytyn päättämismallin mukaan; selvittämätön tulos
pysyy stopping/pending-tilassa. Kierros ei jatka itse snapshotin jälkeen.
Tämä valinta välttää uuden pilvisivutuksen tauko-/jatkomoottorin.

Nykyinen [request-quiesce](../../../apps/desktop/src/main/backendRequestQuiescence.ts)
seuraa HTTP-mutaatiota 30 s:n sulkurajalla.
[Protokollaproxy](../../../apps/desktop/src/main/applicationProtocol.ts)
vapauttaa request-leasen HTTP-käsittelyn palatessa; se ei yksin omista
202:n jälkeistä fetchiä.
[Backendin prosessisulun](../../../apps/desktop/src/runtime/backendProcess.ts)
nykyinen 3 s, request-quiescen 30 s, UI-selvityksen 2 min ja haun 15 min
ovat eri kellot. Tämä sopimus ei pidennä nykyisiä sulkubudjetteja.

Pääikkunan **close** sekä sovelluksen **before-quit** tarvitsevat
saman mainin omistaman valmistelun **ennen ikkunan menetystä ja shutdown()ia**.
Main estää oletussulun synkronisesti ja tarkistaa vain tämän siirtymän
UI-valmistelun. Valmistelun uusi enimmäisodotus on **120 s**;
se ei aloita mutationin kahden minuutin budjettia alusta.
Aikaraja tai virheellinen/puuttuva vastaus ei ole ready tai hylkäys:
hallittu siirtymä pysähtyy ja näkymä säilyy, jos renderer on elossa.

Jos renderer on menetetty, sen muistisyötteen säilymistä ei voida luvata.
Nykyinen mainin kaatumis-/sulkupolitiikka ratkaisee jatkon omistettujen
töiden ja tietokannan kautta ilman väitettä onnistuneesta autosavesta
tai puhtaasta sulusta. Pakko-/käyttöjärjestelmäsululle ei luvata
muistissa olevan syötteen tallentumista.
[Electronin close-tapahtuma](https://www.electronjs.org/docs/latest/api/browser-window#event-close) ·
[Electronin before-quit](https://www.electronjs.org/docs/latest/api/app#event-before-quit)

Tulevan rajatun main↔renderer-valmistelusopimuksen kuori on enintään 1 KiB:
mainin siirtymätunniste, ei-salainen näkymäkonteksti, suljettu syy sekä
ready/blocked-tulos. Sender, pääframe, dokumentti ja aktiivinen siirtymä
tarkistetaan odotusten jälkeen. Ei sisältöä, salaisuutta tai yleistä IPC:tä.
Rendererin ready ei korvaa backendin drainia tai kirjoitusvaltuuden sulkua.

Huomioi nykyisten workspace- ja lasku-PDF-arkistokyvykkyyksien closeen
sidottu documentEpoch. Vetoava close ei saa palauttaa vanhoja valtuuksia
tai katkaista muuta operaatiota huomaamatta. Tarkka capability-kytkentä
ja muiden moduulien regressiot katselmoidaan yhteisessä toteutussopimuksessa.

## Virheet, diagnostiikka ja tuleva näyttö

UI käyttää EKYn i18n-/kenttävirhe-/toimintopalauterakennetta.
Tunnettu tekninen koodi säilyy testeissä ja tyypitetyssä diagnostiikassa;
raakavirhettä, raporttitekstiä, tekijän nimeä, URL-querya tai tokeneita
ei kopioida lokiin, tukipakettiin tai incident-indeksiin.
Sulkumerkki tai näkymäkahva ei ole business-audit-tapahtuma.

Kohdan 5 hyväksytty sopimus sisältää myös aiemman
`400 / invalid_cursor → WR_FETCH_CURSOR_INVALID` -tilamuunnoksen:
vaihe validatePage, julkinen failed-syy sama nimetty koodi,
interrupted / warn / failure -päätetapahtuma ilman paikallista lisävirhettä,
ei incident-kopiota. Se ei muuta tilakuoren kenttiä.
[Kohdassa 4 hyväksytty paikallinen alkuperäisvirhe](cloud-read-integrity.md#virheiden-näkyvyys-ja-tuleva-näyttö)
säilyttää oman erillisen teknisen syynsä ja minimoidun incident-projektionsa.

Close- ja kontekstireitit käyttävät rajattuja uusia operational-tapahtumia
nykyisessä R0-kuoressa vain tarpeellisista siirtymistä/virheistä;
ei omaa loggeria, yleistä metadataa tai jokaisen pollin tapahtumaa.
Tarkat tapahtumanimet ja field/outcome-kytkennät katselmoidaan katalogiin
ennen instrumentointia, toteutuksen ja testien rinnalla.

Tuleva näyttö kattaa ainakin:

- Neljä näkymää, listan 5/20/50/100, fi-lajittelu ja ohjainten tila;
  sisältöversion merkintä sekä erillinen työntekijäviesti/lisätieto.
- 1 800 ms, välitön poistumistallennus, virheellinen välisyöte,
  riippumattomat osat, nopea kirjoittaminen ja vanha kuittaus.
- Alkuperäisen avaaminen kesken kelvottoman syötteen/tallennuksen ja
  paluu samoihin arvoihin, fokukseen sekä jonon tuloksiin.
- Kadonnut PUT-vastaus, myöhäinen ensimmäinen PUT ennen/jälkeen closea,
  samanaikainen sulku/writer, sulun itseodotuksen esto, katkennut close
  sekä 1 000:n raja ja jo varatun saman avaimen uusinta.
- Muuttunut työtila, saman yrityksen restore/restart ja ennen mainia
  viivästynyt vanha request; väärä kehys/otsake ja väärä sulkutoimija.
- Hakutilan remount, piilottaminen, vanha statusVersion, retry-budjetti,
  start-lupa sekä trusted stop ennen maintenance-drainia.
- Pääikkunan X, app.quit, navigointi, työtilan vaihto, restore, rendererin
  menetys, valmistelun aikaraja sekä vanhan callbackin torjunta.
- Workspace-/laskuarkistocapabilityn close-epoch ja laskutuksen nykyinen
  käyttö, tuotannon diagnostiikkaketju sekä packaged backup/restore/restart.

Sovellus-, protokolla-, SQLite- tai packaged-testejä ei ajeta tässä
dokumentointikierroksessa. [Kohdan 6 PDF-sopimus](pdf-preview-contract.md)
on hyväksytty. [Koko ketjun katselmus](README.md#koko-ketjun-katselmus) kokoaa simulaation tuloksen.
