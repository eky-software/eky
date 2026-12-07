# PDF:n katselun, tulostuksen ja viennin tekninen sopimus

**Kohta 6 hyväksytty 17.11.2026; esikatselurajaus päivitetty 27.11.2026.**
[Sisältö ja käyttöpolku](pdf-and-print.md) on jo hyväksytty.
[Nimi-/profiilimalli](android.md#oma-nimi-profiili-ja-raportin-tekijänimi)
ja [desktopin elinkaari](desktop-views-and-lifecycle.md) on hyväksytty.
Tämä sopimus määrittää niiden päälle yhden täsmällisen PDF-avauksen.

**Omistajan tarkennus 27.11.2026:** PDF muodostuu vain **Avaa PDF**
-painalluksesta. Esikatselu toimii vain muistissa myös tuotannossa
nykyisillä käyttöoikeuksilla. Tämä korvaa aiemman katselukansion ja sen
käynnistyssiivouksen. Työraporttia ei kopioida laskuarkistoon automaattisesti.

**Hyväksytty vientirajaus:** erillinen Tallenna PDF tallentaa ensiversiossa
vain uuteen tiedostoon. Olemassa olevan PDF:n korvaaminen jää myöhemmäksi.
Tämä korvaa 16.11. hyväksytyn native-vahvistetun korvauksen mahdollisuuden.
Muistiesikatselu ei muuta vientisopimusta. Tämä dokumentti määrittää
vaatimukset, ei osoita niiden toteutusta tai käyttöönottohyväksyntää.

## Sisältöhetki ja käyttöpolku

**Avaa PDF** toimii aktiivisen yritystyötilan paikallisesta raportista.
Vastaanotto, listaus, raportin avaaminen tavalliseen katseluun,
automaattitallennus, käsittelymerkintä, synkronointi tai backup eivät
muodosta PDF:ää taustalla. Tallenna PDF käyttää jo avatun PDF:n kahvaa;
se ei käynnistä omaa muodostusta.
Ensin controller varmistaa mukaan tulevien kolmen osan tallennukset ja
niiden viimeisimmät revisiot. Valmistelun aikana muokkaavat ohjaimet
pidetään lukittuina; epäselvä/virheellinen tallennus säilyttää syötteen
ja estää PDF-valmistelun. Avaus ei hylkää muutoksia.
Autosaven jo hyväksytty 2 minuutin selvitysraja säilyy erillisenä.

Hyväksytty sisältö lisää aiempaan PDF-listaan paikallisen käsittelytilan.
PDF näyttää:

- alkuperäisen vapaaehtoisen authorName-nimen raportin nimen yläpuolella
- kokonaan työversion, jos olemassa, muuten alkuperäisen muokattavan sisällön
- kaikki kohdetekstit, kirjaukset ja tarvikkeet järjestyksineen
- valitun version tunti-/tarvikeyhteenvedot
- alkuperäisen Työntekijän viestin ja Toimiston lisätiedot erillisinä
- Käsittelemätön/Käsitelty-merkinnän, sisältölähteen, reportId:n ja muodostusajan.

Nimeä ei päätellä UID:stä tai Google-profiilista. Nimen puuttuessa rivi
jätetään pois. Työversiosta puuttuva päivä esitetään **Päivä puuttuu**;
vastaanottoaikaa tai alkuperäisen päivää ei käytetä tilalla.
Puuttuva tunti ei muutu nollaksi.
Yhteenveto ei keksi työjaksoa puuttuvista päivistä.
Muodostaminen ei muuta raporttia, käsittelymerkintää tai pilveä.

## Yksi valmistelu-POST ja irrotettu tulostussisältö

Hyväksytty paikallinen reitti on **POST /work-reports/:reportId/pdf**.
Main kutsuu sitä kerran nimetyn avauskyvykkyyden kautta.
Suljettu JSON-body on enintään **1 KiB**. Kylppäriesimerkissä toimisto on tallentanut lisätiedon, korjannut vedeneristyksen tunnit ja merkinnyt raportin käsitellyksi ennen Avaa PDF -painallusta. Pyyntö käyttää [sisältötallennuksen](content-save.md) sekä [lisätietojen ja käsittelymerkinnän](local-response-contract.md#lisätietojen-ja-käsittelymerkinnän-vastaukset) kuittausten revisioita. PDF näyttää 19,25 h, viisi tarvikeriviä, alkuperäisen kaksirivisen viestin ja toimiston oman lisätiedon.

```json
{
  "expected": {
    "content": {
      "source": "workingCopy",
      "revision": "d5615da8-0baa-48f2-bdf7-d4c4b97df281"
    },
    "officeNotesRevision": "87418305-04b8-4139-a71c-06f747a661dd",
    "handlingStateRevision": "4fd89f70-ec39-422b-b080-30926c06a2c0"
  }
}
```

Alkuperäinen sisältö edellyttää source=original ja revision=null;
työversio source=workingCopy ja UUID-revisio.
Lisätietorevisio on null vain, jos tietuetta ei ole koskaan luotu.
Käsittelytilan revisio on aina UUID.
Pyyntö ei sisällä tekstiä, yritystä, actoria, mutationId:tä, URL:ia tai polkua.

Backend vahvistaa nykyisen paikallisen toimijan, yrityksen ja
**viewWorkReports**-oikeuden. Pilvi-istuntoa ei tarvita.
Yksi lyhyt SQLite-lukutransaktio lukee ja validoi alkuperäisen nimen/viestin,
valitun sisällön, lisätiedot ja tilan sekä vertaa kaikki odotetut revisiot.
Väärä revisio saa 409 / WR_REVISION_CONFLICT; puuttuva tilatietue tai
rikkinäinen työversio on sisältövirhe, ei alkuperäisfallback.

Application muodostaa irrotetun **WorkReportPdfContent**-objektin
yhteenvetoineen. Transaktio päättyy ennen PDFKit-renderöintiä.
Tämän jäädytyshetken jälkeen tehdyt muokkaukset eivät muuta valitun
avauksen sisältöä. Seuraava Avaa PDF lukee uudet vahvistetut tiedot.
PDF-adapteri saa vain sisältöobjektin, ei repositorya tai ajuria.

HTTP 200 palauttaa yhden kokonaan muodostetun PDF-binäärin:

- Content-Type: application/pdf; ei JSON/base64-kuorta
- Content-Length: todelliset tavut; Cache-Control: no-store
- X-Content-Type-Options: nosniff
- turvallinen inline-tiedostonimi Tyoraportti-&lt;UUID&gt;.pdf
- pakkaamaton vastaanotto; virhe ei palauta osittaista 200-PDF:ää.

Work Reports ei luo PDF-taulua, invoice_documents-riviä, backendin
PDF-cachea, saatavuus-GETiä tai pysyvää PDF-arkistoa tätä varten.
Mainin muistissa säilyttämä esikatselu ei ole auktoritatiivinen resurssi.
Laskun [binäärireitti](../../../apps/backend/src/modules/invoicing/http/approvedInvoiceDocumentRoutes.ts)
on tekninen vertailukohta, ei raportin pysyvyysmalli.

## Main-kyvykkyydet ja sama tavukopio

Hyväksyttyjä nimettyjä IPC:itä on kaksi, kummankin pyyntö/vastaus enintään
**1 KiB** ja formatVersion=1:

| Kyvykkyys | Pyyntö ja onnistunut tulos |
| --- | --- |
| openWorkReportPdf | viewContext, reportId ja yllä oleva expected; palauttaa pdfHandle-UUID:n. |
| saveWorkReportPdf | sama viewContext ja pdfHandle; palauttaa saved/cancelled tai turvallisen virhetuloksen. |

App injektoi toiminnot Work Reportsille niiden julkisen rajapinnan kautta.
Business-renderer ei saa PDF-tavuja, resurssiosoitetta, natiivipolkua,
tulostinta, backend-originia, HTML:ää tai session-salaisuutta.
Main validoi senderin, pääframen, hyväksytyn business-dokumentin,
suljetut kentät sekä kohdan 5 näkymäkontekstin ennen ensimmäistä awaitia.
Main kaappaa oman runtime-/dokumenttisidontansa ja tarkistaa sen odotusten
jälkeen sekä ennen ikkunan näyttämistä tai kahvan palautusta.

Main johtaa kiinteän PDF-reitin itse, lisää yksityisen paikallisen session
ja käyttää ennalta jäädytettyä näkymäkontekstia.
PDF:n binäärireittiä ei avata business-rendererin yleiseen protokollaproxyyn.
Selaintilan kehitys käyttää eksplisiittistä synteettistä sovitinta;
sillä ei korvata tuotantodesktopin main-rajaa.

Main lukee vastauksen rajatusti, tarkistaa statuksen, MIME-tyypin,
todellisen tavumäärän ja sovitun PDF-perusmuodon ennen resurssin julkaisua.
Pelkkä %PDF-tunniste ei ole PDF:n turvallisuus- tai sisältötodiste;
tavut tulevat vain valtuutetusta omasta backend-muodostuksesta.

Resurssiraja on **yksi valmistelu, yksi mainin omistama enintään 10 MiB:n
PDF-puskuri, yksi kahva ja yksi työraportin katseluikkuna**. Katselu ja
erikseen pyydetty vienti käyttävät samaa muuttumatonta PDF-puskuria.
Vientiwriterin yksi enintään 10 MiB:n omistettu sibling-temp kuuluu vain
vientisopimukseen. Uusi avaus sulkee vanhan katselun ja mitätöi kahvan
sekä osoitteen ennen valmistelua.
Jos vanhalla resurssilla on vielä omistettu vientityö, uusi avaus saa busy-
palautteen työn ratkeamiseen asti. Main ei pidä toista täyttä PDF-puskuria
katselu-, range- tai vientikäyttöä varten.

Backendissä sallitaan yksi muodostus kerrallaan ilman rajatonta jonoa.
Mainin avauksen kokonaisbudjetti on **30 s** autosaven selvityksen jälkeen;
backendin muodostuksen 30 s kuuluu saman kutsun kokonaisaikaan.
PDF:n tavuraja tarkistetaan chunkien kertymästä ennen koko puskurin yhdistämistä.
10 MiB rajoittaa mainin omistaman PDF-puskurin tavumäärää, ei mainin,
backendin tai Chromiumin prosessin RSS:ää. Aikaraja ei ole kapasiteettitodiste.

Timeout/AbortController/Promise.race ei yksin pysäytä PDFKit-piirtoa.
Adapterin pitää tukea omistettua, rajattuihin työosiin jaettua keskeytystä
tai erikseen katselmoitua eristettyä ajotapaa. Muodostuspaikka ja resurssit
vapautuvat vasta työn todelliseen settlementiin; aikakatkaisu ei aloita
rinnakkaista jäljelle jäävän työn ohittavaa muodostusta.
PDFKit ja mahdolliset fontit pysyvät infrastructure-adapterissa.

## Katselu ja tulostus

Main omistaa yhden uudelleenkäytettävän **ei-pysyvän preview-sessionin**
desktop-main-runtimen eliniälle. Se luodaan ilman `persist:`-etuliitettä
asetuksella `cache: false` ja pidetään erillään business-ikkunan sessiosta.
PDF-tavuja ei lueta levystä eikä kirjoiteta levylle esikatselua varten.
Esikatselulla ei ole tiedostopolkua, `file://`-osoitetta, levy-fallbackia
tai käynnistyksen orposiivousta. Laskujen storage, arkistoasetus ja
retry-journal pysyvät erillään.

Jokainen avaus saa mainin luoman yksilöllisen resourceId:n ja yksityisen
resurssiosoitteen; osoitetta ei käytetä uudelleen eikä vanhaa osoitetta
aliaksoida nykyiseen puskuriin. Session handler vahvistaa resurssin
identiteetin ja voimassaolon jokaisella load-/range-luvulla.
Myöhäinen vanhan avauksen pyyntö torjutaan, eikä se saa uuden PDF:n tavuja.
Ei business-API-proxyä tai session-salaisuutta.

PDF-ikkuna ei saa preloadia, Nodea, yleistä IPC:tä, webviewtä tai DevToolsia.
Sandbox, contextIsolation ja webSecurity ovat käytössä.
Uudelle sessionille kytketään omat permission-deny-, popup-,
navigointi- ja ulkoisen verkkosisällön estot; defaultSessionin asetukset
eivät yksin todista niitä. Katselimen uudelleen- ja range-luvut palauttavat
saman muuttumattoman puskurin. Preview-protokollan vastauksissa, myös
osittaisissa range-vastauksissa, on HTTP `Cache-Control: no-store`.
[Electronin session-kohtainen protokolla](https://www.electronjs.org/docs/latest/api/protocol#using-protocol-with-a-custom-partition-or-session)

Katselimen sisäinen download/save estetään sessionin **will-download**-
rajalla. Business-pääikkunan **Tallenna PDF** käyttää nimettyä main-
kyvykkyyttä. Sisäinen latauspainike ei saa kiertää vientisopimusta.
[Electronin will-download](https://www.electronjs.org/docs/latest/api/session#event-will-download)

Tulostus käyttää hyväksytysti Chromiumin PDF-katselimen normaalia
tulostustoimintoa. Erillistä print-IPC:tä tai silent-tulostusta ei lisätä.
printToPDF muodostaa verkkosivusta uuden PDF:n; sitä ei käytetä tämän
jo muodostetun raportin uudelleenluontiin.
[Electronin print](https://www.electronjs.org/docs/latest/api/web-contents#contentsprintoptions-callback) ·
[printToPDF](https://www.electronjs.org/docs/latest/api/web-contents#contentsprinttopdfoptions)

Sama lähde-PDF säilyy katselussa, tulostuksessa ja viennissä.
Tulostinajurin spoolia tai virtuaalitulostimen tuottamaa tiedostoa ei luvata
byte-identtiseksi mainin vienniksi. OS:n tulostusdialogin mahdollinen
tiedostokohde kuuluu käyttöjärjestelmälle, ei mainin vientiwriterille.
Tulostusdialogin avautuminen ei todista paperin tulostumista.
OS:lle jo luovutettua työtä ei luvata perutuksi katselun sulkemisella.

## Vienti uutena tiedostona

Tämä on kohdan 6 **hyväksytty vientirajaus**, joka ei muutu
muistiesikatselun myötä. Tämä kappale koskee vain käyttäjän erillistä vientiä.
Tallenna PDF avaa mainin native-dialogin nimellä **Tallenna PDF uutena
tiedostona**. Main ehdottaa reportId:stä ja omasta turvallisesti muotoillusta
PDF-hetkestä johdettua .pdf-nimeä. Raportin otsikko/nimi ei määrää polkua.
Renderer ei toimita natiivikohdetta tai korvausparametria.

Oletuskansio on sama yrityskohtainen kansio, jonka aktiivisen työtilan
**Oma yritys → Paikallinen arkisto → Avaa kansio** avaa. Main hakee asetuksen jokaisella
tallennuskerralla. Jos arkistoa ei ole asetettu tai kansio ei ole käytettävissä,
valintaikkuna ehdottaa pelkkää tiedostonimeä. Käyttäjä voi vaihtaa kansiota
ja vahvistaa tallennuksen valintaikkunassa.

Dialogin peruminen ennen julkaisua palauttaa cancelled.
Olemassa oleva kohde palauttaa turvallisen **Valitse toinen tiedostonimi**
-palautteen. Dialogin mahdollinen oma korvausvahvistus ei muuta
hyväksyttyä no-overwrite-sääntöä. Main estää kaikki EKYn hallitut
asennus-, runtime-, workspace-, recovery- ja muut yksityiset juuret,
myös alias-, symlink-, hardlink- tai reparse-reitin kautta.

Hyväksytty atominen julkaisu käyttää täysin kirjoitettua ja syncattua
omaa sibling-temp-tiedostoa ja **no-replace-hardlink**-julkaisua.
Tässä hardlink on vain alkuperäiseen samassa operaatiossa muodostettuun
tempiin liittyvä atominen viimeistely, ei release-/testilähteen klooni.
Julkaisun ja oman temp-linkin siivouksen identiteetit validoidaan.
Ei COPYFILE_EXCL-kopiointifallbackia, kohteen etukäteispoistoa tai
olemassa olevan tiedoston korvaavaa rename-fallbackia.

Kohdehakemiston ja sen esi-isäketjun identiteetti/containment on pidettävä
vakaana stagingin ja julkaisun yli. Pelkkä lstat/realpath ja uusintatarkistus
ei sulje path-swap-kilpailua. Tarkan directory-/file-handle-pinnauksen
toteutus valitaan ja katselmoidaan ennen writer-koodia.
Tällä lähdekatselmuksella ei ole todistettu valmista pinnausmekanismia.
Mahdollinen uusi native-riippuvuus hyväksytään erikseen.

Vienti sallitaan vain kohteisiin, joissa julkaisu- ja pinnaussopimus
voidaan toteuttaa ja todentaa. Hardlinkin tai vakauden tuen puuttuminen
on **unsupportedDestination**, ilman turvattomampaa fallbackia.
Esimerkiksi kaikki irrotettavat tiedostojärjestelmät eivät tue hardlinkkiä.
Tämä on todellinen ensiversion käyttöraja, ei yleinen lupaus kaikkien
levyjen tai verkkokohteiden tuesta. Käyttäjä voi valita toisen sijainnin.

Mainin **publication-admission** ja kontekstin sulku käyttävät yhtä atomista
rajaa. Stale/cancel ennen admissionia ei julkaise tiedostoa.
Ennen sulkua hyväksytty writer pysyy vanhan resurssin täsmätavuissa ja
yhteinen lifecycle odottaa sen todellista julkaisu-/siivoustulosta ennen
uuden runtime-kontekstin aktivointia. Native-dialogin odotus ei ole commit.

Enintään yksi vienti/native-dialogi kerrallaan. Julkaisu-/tiedosto-I/O:n
hyväksytty odotus on **30 s dialogin valinnan jälkeen**;
käyttäjän dialogiajalle ei luvata tiedostotyön valmistumisaikaa.
Odottava dialogi ei vielä omista writer-leasea. Kontekstisulku mitätöi
sen julkaisuluvan atomisesti ja päättää sovelluksen odotuksen turvalliseen
peruutustulokseen ennen yhteistä valmistelurajaa. Natiividialogin sulkua
pyydetään vain käytetyn API:n tukemalla tavalla; showSaveDialogille ei
oleteta erillistä peruutusparametria tai sulun valmistumislupausta.
Alkuperäiselle OS-promiselle jää vain myöhäisen tuloksen hylkäävä ja slotin
vapauttava finalizer: ei tiedosto-I/O:ta, uutta julkaisulupaa tai business-
palautetta vanhaan kontekstiin. Lifecycle-drain ei odota käyttäjän
natiividialogivastausta rajatta, mutta slot pysyy varattuna todelliseen
settlementiin eikä uutta dialogia avata rinnalle.

Publication-admissionin jo ylittäneellä writerillä on operaatiokohtainen
viimeistely-/siivousvaltuus vain omaan jäädytettyyn puskuriin ja vahvistettuun
kohteeseen. Myöhempi kontekstisulku ei katkaise tuloksen selvittämistä.
Jos writer ei ratkea kohdan 5 yhteisen 120 s valmistelurajan kuluessa,
vaihto/sulku palautuu ei-valmiiksi eikä uutta runtimea aktivoida.
Jo aloitettu OS-operaatio voi päättyä timeoutin jälkeen:
saved vaatii varmennetun kokonaisen julkaisun, epäselvä tulos säilyy unknown.
Ei automaattista uusintaa tai väitettä ettei tiedostoa syntynyt.

Siivotaan vain oman operaation todistettu temp; vaihdettua tai vierasta
kohdetta ei poisteta. Siivousvirhe ei kumoa jo varmennettua julkaisua,
mutta säilyy erillisenä teknisenä syynä. Julkaistua tiedostoa ei poisteta
myöhäisen cancelin perusteella.

## Elinkaari, virheet ja fonttikattavuus

Kahva sidotaan samaan business-dokumenttiin, näkymäkontekstiin,
yritystyötilaan ja backend-generationiin. Vanha/tuntematon kahva ei
avaa tai vie mitään. Main tarkistaa sidonnan odotusten jälkeen ennen
uutta toimintoa tai business-palautetta. Jo hyväksytyn writerin rajattu
viimeistelyvaltuus ja tuloksen selvitys säilyvät edellä kuvatusti.

Toteutunut dokumentti-/työtila-/runtime-vaihto, rendererin menetys tai
varsinaisen shutdown-admissionin sulku mitätöi kahvan ja resurssiosoitteen
sekä sulkee katselun. Myös käyttäjän sulkema PDF-ikkuna mitätöi molemmat
uusilta kutsuilta. Epäonnistunut avaus ei jätä luettavaa resurssia.
Uudelleenkäynnistys ei palauta aiempaa esikatselua, osoitetta tai kahvaa.
Jo hyväksytty writer säilyttää vain oman puskurivarauksensa
ja viimeistelyvaltuutensa, ei avoimen preview-kahvan yleistä käyttöoikeutta.
Pelkkä vetoava close-aie tai tavallinen backup-snapshot ei mitätöi resurssia.
Puskuri vapautuu vasta previewn ja sen omistettujen käyttäjien päätyttyä.
Muodostus, dialogi ja vienti kuuluvat yhteiseen lifecycle-seurantaan;
POST-metodi ei itsessään kerro business-datan muutoksesta.

HTTP-virhe käyttää nykyistä enintään 8 KiB:n WR-kuorta.
Nykyiset 400/413/403/404/409-koodit säilyvät tarkoituksissaan.
PDF:n hyväksytyt koodit ovat **503 / WR_PDF_UNAVAILABLE** (busy tai
valmistelun admission ei ole käytettävissä) ja **500 / WR_PDF_FAILED**.
Fontti-, tavuraja-, aikaraja-, sisältö- ja renderer-häiriöille nimetään
erillinen turvallinen tekninen syy. PDF-virhe ei käynnistä tallennustuloksen selvitystä.

IPC:n tulokset ovat suljettuja:
open palauttaa opened + pdfHandle tai failed + turvallinen code;
save palauttaa saved, cancelled tai failed + code.
Konteksti-, handle-, kohde- ja capacity-virheet erotetaan.
Epäselvä vientitulos on failed + WR_PDF_EXPORT_OUTCOME_UNKNOWN,
ei onnistunut vienti eikä uusi yritys. Näissä ei palauteta polkua,
PDF-tavuja tai raakapoikkeusta. Tarkka enum-/i18n-kytkentä kuuluu
toteutussopimukseen nykyisen virhearkkitehtuurin sisällä.

A4-raportti rivittää myös yhden pitkän kentän sivujen yli.
Koko valittu teksti säilyy: ei ellipsiä, pois leikattua riviä tai vain
ensimmäistä sivua. Pientä sivumääräkattoa ei lisätä luvaten kaikkien
sallittujen tekstien mahtuvan. 10 MiB/30 s on suunnitteluraja,
jonka riittävyys pitää osoittaa pahimpien sallittujen tekstien avulla.

Työraportin PDF:n pysyvä fonttivalinta on paikallisesti pakattu
Adobe Source Sans 3 Regular ja Bold [julkaisusta 3.052R](https://github.com/adobe-fonts/source-sans/releases/tag/3.052R).
Asennuspaketti sisältää alkuperäiset TTF-tiedostot, [SIL Open Font License
1.1:n](../../../apps/backend/src/resources/work-report-fonts/LICENSE.md) ja
[Adoben tekijänoikeusilmoitukset](../../../apps/backend/src/resources/work-report-fonts/NOTICE.txt).
PDFKit upottaa fonttien osajoukot PDF:ään. PDF:n voi muodostaa ja lukea verkotta.

Kokeessa näkyivät ja kopioituivat suomalaiset ääkköset, puolalaiset merkit
kuten Łukasz-nimen Ł sekä testatut kreikkalaiset ja kyrilliset nimet.
PDF-adapteri normalisoi vain PDF:ään piirrettävän tekstin NFC-muotoon. Myös
yhdistelmä o + U+0308 kopioitui kokeessa oikein NFC-käsittelyn jälkeen.
Raportin lähdeteksti säilyy ennallaan.

Kattamaton merkki tai tuen ulkopuolelle rajattu yhdistelmä keskeyttää PDF:n
valmistelun. Sovellus näyttää PDF:n avausvirheen. Backend palauttaa
`500 / WR_PDF_FAILED` ja kirjaa turvallisen teknisen syyn
`WR_PDF_UNSUPPORTED_GLYPH`. Vientiwriterin hakemistopinnauksen katselmointi
ja todennus kuuluvat vientisopimukseen.

## Toteutuksen rinnalla kerättävä näyttö

- Yhden read transactionin sisältöhetki, kaikkien revisioiden ristiriidat,
  alkuperäinen authorName/viesti, puuttuva päivä/tunti ja tyhjennetyt lisätiedot.
- Ilman Avaa PDF -painallusta ei muodostusta tai arkistotehtävää;
  vastaanotto, autosave ja backup eivät laukaise niitä.
- Samat täsmätavut previewn latauksissa/range-pyynnöissä ja viennissä;
  myöhempi raporttimuutos ei vaihda niitä. Uusi avaus lukee tuoreen version.
- Mittaa mainin omistamien PDF-puskurien määrä ja PDF-tavut avauksessa,
  toistuvissa load-/range-luvuissa ja viennissä: enintään yksi 10 MiB:n
  puskuri. Todista puskurivarauksen vapautuminen sulussa, kun viimeinen
  omistettu käyttäjä päättyy. Mittaus ei ole prosessin RSS-raja.
- Todista erillinen ei-pysyvä `cache: false` -sessio ja backendin sekä
  preview-protokollan `Cache-Control: no-store`. Katselu, sulku ja restart
  eivät tuota tai palauta preview-PDF:ää levystä tai välimuistista. Laskujen
  varasto, arkisto, journal ja raportin backup-/palautusraja eivät muutu.
  Nimetty `DESK-WORK-REPORT-PDF-CACHE-001` tarkistaa Windowsissa oikean
  protokollan kokonaiset ja osittaiset vastaukset sekä suljetun testiprofiilin
  levyhavainnot ennen uudelleenkäynnistystä. Uudessa istunnossa vanha osoite
  ei palauta PDF:ää edes range-pyynnöllä. Levyhavainto rajataan fixturen
  omiin hakemistoihin; se ei ole koko koneen forensiikkaa tai sivupiirtotodiste.
- Sallittujen tekstien ääritapaukset, pitkä yksi kenttä, rivinvaihdot,
  sivunvaihdot, aidosti näkyvät ääkköset/Unicode/glyphit sekä fonttipaketointi.
- 1 KiB, 10 MiB ja 30 s; streamirajan ylitys ennen concat-operaatiota,
  keskeytys ja työn todellinen settlement sekä rinnakkaisen valmistelun busy.
- Väärä frame/sender/context/handle ja myöhäinen backend-vastaus. Todista
  jokaiselle avaukselle uusi osoite ja vanhan osoitteen load-/range-estot
  käsin suljetun ikkunan, kontekstisulun, uuden avauksen ja restartin jälkeen;
  ulkoinen verkko ja popupit pysyvät estettyinä.
- Kohteen olemassaolo, managed-root-/linkki-/reparse-/path-swap-estot,
  hardlink-epätuki, omistettu temp, peruutus ennen/jälkeen publication-admissionin
  ja uuden runtimen aktivoinnin odotus. Myöhäinen native-dialogivastaus
  kontekstisulun jälkeen ei tee I/O:ta tai pidätä drainia rajatta.
  Jo hyväksytyn writerin tulos selvitetään myös kontekstisulun jälkeen.
  Epäselvä tiedostotulos ei ole saved.
- Windowsissa kaksi erillistä natiivikatselimen koetta: Chromiumin oman
  tulostustoiminnon on avattava natiivi tulostusdialogi, ja katselimen oma
  download/save on estettävä ilman tiedoston syntymistä. Pelkkä
  `will-download`-käsittelijän testi tai Tallenna PDF -vienti ei todista niitä.
- Packaged Electronissa alku, keskisivu ja viimeinen sivu, natiivikatselimen
  tulostus- ja latausrajat sekä nimetyn viennin avautuva PDF; vanhan
  lasku-PDF:n regressio. Development-ajo ei korvaa pakettinäyttöä.
- Elinkaarisulkua muuttavan toteutuksen nykyinen packaged backup →
  inspect → restore → restart → compare -portti.

Operational-tapahtumat käyttävät nykyistä R0-katalogia ja teknisiä
turvallisia syitä. Ei raportti-/henkilötekstejä, tiedostopolkuja,
katseluosoitteita, kahvoja, PDF-tavuja tai raakavirheitä lokeihin, Diagnosticsiin, tukipakettiin
tai incident-indeksiin. Tavanomaisen native-dialogin peruutus ei ole virhe.
Muodostus, tulostus ja vienti eivät luo business-auditin tilasiirtymää,
mutation receipt -riviä tai automaattista business-artifactia.
Muistiesikatselu ei kuulu backuppiin, palautuspisteeseen tai tukipakettiin;
käyttäjän erikseen viemä PDF ei kuulu automaattiseen business-backupiin.
Raportin SQLite-data kuuluu edelleen normaaliin varmuuskopioon. Uusi
Avaa PDF palautuksen jälkeen muodostaa uuden esikatselun nykyisestä datasta.

Tämä on hyväksytty sopimus, ei toteutus- tai testinäyttöä. Aiempiin
katselutiedostoihin perustuva tarkistus ei ole muistiesikatselun hyväksyntäportti.
