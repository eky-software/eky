# Testausohjeet

Tämä dokumentti määrittelee Eky-projektin testauksen periaatteet.

Testauksen tavoite on varmistaa, että liiketoimintasäännöt, turvallisuuskriittiset polut ja moduulirajat toimivat oikein.

## Testauksen pääperiaatteet

Testaa ensisijaisesti sääntöjä, laskentaa, tilasiirtymiä ja kriittisiä työnkulkuja.

Älä testaa vain sitä, että komponentti renderöityy, jos testillä ei ole todellista arvoa.

Pidä testit luettavina ja kohdistettuina.

Onnistuva normaalipolku ei yksin riitä kriittiselle toiminnolle. Testeissä
huomioidaan riskin mukaan myös virheelliset syötteet, raja-arvot, odottamattomat
toimintajärjestykset, toistuvat pyynnöt, käyttöoikeuksien puuttuminen,
yritysrajan ylitysyritykset ja turvalliset virhevastaukset.

Poikkeavia tapauksia ei testata satunnaisesti vain testimäärän kasvattamiseksi.
Testit johdetaan toiminnon luottamusrajoista, liiketoimintasäännöistä ja
todellisista väärinkäyttö- tai rikkoutumistavoista.

## Checkpoint-Pohjainen Testikadenssi

Jokaisen tehtävään kuuluvan ajon seuranta ja virhetodisteiden säilyttäminen
noudattavat [työnkulun CI-seurantaohjetta](workflow.md#ci-ajon-seuranta-ja-virhetodisteet).
Tämä koskee myös paikallista testiajoa ja mergeä seuraavaa `main`-ajoa.

Laaja ominaisuus jaetaan toiminnallisiin checkpointteihin. Jokaisen checkpointin
jälkeen ajetaan muuttuneeseen vastuuseen suoraan kohdistuvat testit. Näin
virhe paikantuu pieneen muutokseen eikä työn loppuun kerätä tietoisesti
rikkinäistä välitilaa.

Testikadenssi suhteutetaan riskiin:

- jokaisen toiminnallisen checkpointin jälkeen ajetaan muuttuneiden tiedostojen,
  käyttötapausten, reittien, adapterien ja komponenttien kohdetestit
- koko workspacen testit, typecheck ja tarvittavat buildit ajetaan, kun
  checkpointit muodostavat yhden eheän toiminnallisen kokonaisuuden
- riskiin perustuvat system-, web-, security-, fault- ja critical-E2E-testit
  ajetaan ennen pull requestin valmistumista
- Electron-E2E, Windows-paketointi ja packaged smoke ajetaan vain, kun muutos
  koskee Electronia, desktop-capabilityä, paketointia tai näiden luottamusrajaa
- stress- ja soak-testit ovat erillisiä manuaalisia release-portteja eikä niitä
  ajeta tavallisena checkpoint- tai pull request -testinä
- dokumentaatio-, kommentti- ja selvästi ei-toiminnallinen tyylimuutos voi
  jättää testit ajamatta, kun syy raportoidaan

Jokaisen commitin ei tarvitse ajaa koko E2E-matriisia. Commit ei kuitenkaan saa
olla tietoisesti rikkinäinen: sen oman vastuualueen kohdetestien pitää olla
vihreitä ja julkaistujen sopimusten säilyä käyttökelpoisina.

Checkpoint-kadenssi ei vähennä GitHubin required check -portteja. CI ajaa
edelleen sille dokumentoidut merge-portit riippumatta paikallisen työn
checkpoint-jaosta.

Salatun CI-aineiston kehityscheckpointille on erillinen
`pnpm --filter @eky/desktop installer:test:encrypted-evidence:quick`.
Se valitsee positiivisesti kuusi nimettyä RM-raportin sopimustestiä ja kolme
CI-keräimen alusta-, lähde- ja ajosidontatestiä sekä oman valintasopimustestinsä.
Ankkuroitu nimilista ei ota uusia tapauksia automaattisesti mukaan eikä aja
GPG-avainten luontia, salausta tai purkua. Tämä ei ole salaus-, purku-,
integraatio- tai hosted-hyväksyntä. Täysi `installer:test:encrypted-evidence`
(11 tiedostoa), `:core` (10 tiedostoa), pakettiajurin komento ja CI-portit
säilyvät ennallaan; nopea ajo ei korvaa niitä. Valinnan sopimuksen tarkistaa
[`encryptedEvidenceQuickSelection.test.mjs`](../../apps/desktop/installer/windows-acceptance-harness/encryptedEvidenceQuickSelection.test.mjs).

Nimetyn kohdeajon hyväksyntä vaatii näytön juuri valitun testitapauksen
suorituksesta. Pelkkä exit 0 tai testitiedoston latauksen läpäisy ei riitä;
sisäisen testin nimi esimerkiksi generoidussa lähdetekstissä ei ole ulomman
testiajurin valittava tapaus.

Raskaan acceptance-matriisin CI-kadenssi erotetaan tavallisesta moduuli-PR:n
palautesyklistä. Nopeiden porttien pitää antaa palaute jokaisesta muutoksesta,
mutta installer-, packaged-, legacy- ja fault-matriisit ajetaan vain niiden
suojaaman riskipinnan muutoksista sekä kokonaisina `main`-, yö-, manuaali- ja
release-portteina. Required checkin nimi ja aggregaattorin terminal-tulos
pidetään vakaana myös silloin, kun raskas alijoukko on riskiluokituksen vuoksi
ohitettu.

Seuraavan checkpointin lähtökohta on tunnettu vihreä baseline. Punainen,
peruttu, flaky tai keskeneräinen tarkistus ei ole läpäisy. Rajatun,
ei-kriittisen puutteen aikana riippumaton kehitystyö voi jatkua vain alla
kuvatulla määräaikaisella poikkeuksella. Uusinta, testin ohitus, pidempi
timeout tai uusi rebuild eivät itsessään todista vikaa korjatuksi.

Asynkronisen testin valmistuminen sidotaan aina havaittavaan tapahtumaan tai
tilaehtoon, kuten prosessin `exit`- ja `close`-tapahtumiin, health-vastaukseen,
validoituun result-artifactiin, MSI:n product stateen tai täsmällisen
prosessipuun poistumiseen. Kiinteää odotusta ei käytetä onnistumisen
edellytyksenä eikä ajoitusongelmaa korjata vaihtamalla yksi sekuntiluku
toiseen. Jos alustalta ei ole saatavissa tapahtumaa, rajattu polling saa vain
tarkistaa samaa nimettyä ehtoa ja sen pitää palautua heti ehdon toteutuessa.
Erillinen enimmäisaika säilytetään fail-closed-turvarajana; sen täyttyminen on
virhe eikä valmis-signaali.

Jaettuja Vitest-mokkeja käyttävän ketjusarjan uusi testialustus saa tyhjentää
historiat vasta edellisen työn, loppuväittämien, loppuhookien ja
resurssisiivouksen todetun päättymisen jälkeen. `restoreAllMocks()` palauttaa
spy-kytkennät, mutta ei korvaa `clearAllMocks()`-kutsun historian vapautusta.
Tyhjennys ei saa nollata säilytettävää toteutusfunktiota tai kadottaa
ensivirheen aineistoa. Se ei myöskään yksin todista yksittäisen testin
muistihuippua rajatuksi.

Windows-prosessipuun omistajuus ei saa perustua pelkkään parent PID -ketjuun,
koska poistuneen prosessin PID voidaan käyttää uudelleen. Omistetun lapsen
pitää kuulua samaan täsmälliseen creation identity -ketjuun ja sen syntymäajan
pitää olla sama tai myöhempi kuin todistetun vanhemman. Ennen omistettua juurta
syntynyt prosessi ja sen jälkeläiset torjutaan siivouksesta fail closed.

### Testin, tuotannon ja CI:n aikabudjetit

Testin timeout, valmistelun ja sulun rajat, tuotannon operaation määräaika
sekä CI-työn kokonaisbudjetti ovat eri sopimuksia. Yhden muutos ei muuta
muita eikä pidempi testi todista viivettä korjatuksi. Käytä muuttuvan ketjun
nykyistä elinikäapuria: keskeneräinen työ ja sulku odotetaan todetusti loppuun,
ja ensivirhe säilyy erillään siivousvirheestä. Odota tapahtumaa tai täsmällistä
tilaehtoa, älä lisää kiinteää unta. Hyväksytyn työpaketin paikallisessa
diagnostiikassa ja todennuksessa agentti saa ilman uutta lupaa muuttaa nimetyn
testin mitattavan väittämän odotusta, testiajurin aikarajaa tai testikohtaista
kokonaisrajaa tilapäisesti sekä perustellusti pysyvästi.
Kirjaa kysymys, lähtö- ja koeraja, työ- ja siivousrajat sekä ensivirheen säilytys;
pysyvän muutoksen perustelu ja näyttö kuuluvat samaan omistavaan kohtaan.
Palauta tilapäisen kokeen normaali raja ja varmista palautus myös virheessä.
Raportoi diagnostinen tulos erillään normaalista hyväksyntänäytöstä: pidempi
odotus ei yksin todista viivettä korjatuksi. Nykyinen seuranta ja uusintaraja
säilyvät, eikä ajoitusvaltuus salli muuttumattomia uusintoja vihreään asti.
Sovelluksen aikarajat, CI:n kokonaisbudjetti sekä turva-, siivous- ja
julkaisuportit ovat erillisiä päätöksiä. Valmistelun siirto ei saa piilottaa
kokonaisajan kasvua.

## Web-CI:n kokonaisbudjetti

Omistajan 23.10.2026 hyväksymä `Web critical E2E` -työn kokonaisaikaraja
on 20 minuuttia. Sama raja kattaa selainympäristön valmistelun, nykyisen
kriittisen testijoukon ja työn loppuvaiheet. Muutos koskee vain
repositoryjuuren `.github/workflows/ci.yml`:n `e2e-web-critical`-työtä.

Testien, Playwrightin, käynnistyksen, prosessisiivouksen ja salatun
virhekeräyksen omat aikarajat, uusintaehdot ja pakolliset tulokset säilyvät.
`failOnFlakyTests` säilyy: yhteysvirheen jälkeinen läpäisy ei muutu
hyväksynnäksi pidemmän kokonaisbudjetin vuoksi. Aiemmat katkaisut,
ensivirheet ja puuttuvat siivoustodisteet jäävät erillisiksi havainnoiksi.
Kokonaisrajan ja muuttumattoman testikomennon tarkistaa nykyinen
`ciRunAcceptance.test.mjs`; Linuxin valmistelukytkentä vaatii saman rajan.

## Desktopin Vitest-rinnakkaisuus

Desktopin tavallisen `vitest run` -ajon enimmäistyöntekijämäärä on neljä.
Pienempi nykyinen run-tilan oletus säilyy: raja on
`min(4, max(availableParallelism() - 1, 1))`. Asetus sijaitsee
[`apps/desktop/vitest.config.mjs`](../../apps/desktop/vitest.config.mjs):ssä,
joten normaali työtilan `pnpm test` sekä core-CI käyttävät sitä.
Tämä pakettikohtainen raja ei muuta muiden pakettien sisäistä rinnakkaisuutta,
testivalintaa, eristystä, testiaikarajoja, uusintoja tai CI:n kokonaisaikarajaa.

[Ajokytkennän regressiot](../../apps/desktop/scripts/test-command-wiring.test.mjs)
tarkistavat vähäydinrajat ja Vitestin todellisen asetuksen lataamisen.
Rinnakkaisuusraja hallitsee samanaikaista testityötä; sen kanssa onnistunut
ajo ei yksin todista aiemman aikakatkaisun juurisyytä tai sovellusvirheen
korjautumista. Aikaisemmat hylkäykset säilytetään erillisinä havaintoina.

Desktopin tavallinen `test`-komento ajaa lisäksi pakollisen
`test:deletion:roles`-vaiheen ennen nykyisiä Node-testejä. Vain
`workspaceDeletionRolesCommand.test.ts` erotetaan ensimmäisestä
Vitest-poolista, ja koko tiedosto ajetaan sen jälkeen yhdellä työntekijällä
ilman tiedostorinnakkaisuutta. Molemmat nykyiset Vitest-reporterit säilyvät.
Vaiheita yhdistää `&&`: epäonnistunutta vaihetta ei ohiteta. Muut testit,
Vitestin oletusasetukset ja CI:n kokonaisrajat eivät muutu. Ketjutestin
nykyisen budjetin omistaa [nimetty testibudjetti](#rooliketjun-yhdistelmätestin-aikabudjetti).
Ajokytkennän kielteiset kontrollit ja Vitestin todellisen
tiedostovalinnan vertailu todentavat, ettei jako jätä testejä pois tai aja
niitä kahdesti. Luettelointi ei korvaa koko komennon ajotodistusta, eikä
sarjallistuksen läpäisy ratkaise aiemman aikakatkaisun syytä.

### Rooliketjun yhdistelmätestin aikabudjetti

12.11.2026:n delegoidulla testiajoitusvaltuudella vain
`workspaceDeletionRolesCommand.test.ts`:n
`deletes all ten roles and every legacy member through one actual file command, preserving foreign owners`
saa 240 sekuntia aiemman 180 sekunnin sijaan. Koko 23 kohteen valmistelu,
aloitusjulkaisu, fyysinen poisto, rekisteri, metadata, viimeistely ja
säilyvien tavujen loppuväittämät sisältyvät samaan rajaan. Vaihemittaus erotti
etenevät tarkistukset yhdestä odottavasta kutsusta, ja valmistumisdiagnoosi
läpäisi kaikki alkuperäiset väittämät. Normaali kohdetodennus vaaditaan erikseen.
Muiden testien, sovelluksen, siivouksen ja CI:n rajat eivät muutu.
Ensihylkäykset säilyvät; budjetti ei osoita nopeuskorjausta tai salli lisänostoja
automaattisesti. Yhden työntekijän ajokytkentä ja nykyiset reporterit säilyvät.

## Core-CI:n pakettisarjojen ajo

Core-CI ajaa pakettien nykyiset testiskriptit kahdessa peräkkäisessä työssä.
Pakettien sisäiset työntekijämäärät, testikohtaiset aikarajat,
pretest-vaiheet, eristys, reporterit ja testivalikoima säilyvät. Juuren
orkestroiva `eky-software`-skripti suljetaan nimenomaisesti pois, joten
samoja sarjoja ei käynnistetä sen kautta uudelleen. Riippuvuusjärjestys ja
ensimmäiseen epäonnistuneeseen pakettiin pysähtyminen säilyvät.

Omistajan 6.11.2026 hyväksymä työnjako erottaa pakettitestit ja niiden
jälkeiset tarkistukset kahteen pakolliseen peräkkäiseen Linux-työhön.
`test-packages` (`Package regression tests`) ajaa desktopin koko nykyisen
testiskriptin: tavallisen Vitest-vaiheen, erillisen rooliketjun ja Node-testit.
`verify` (`Test, typecheck and build`) odottaa sen onnistumista ja ajaa
ensin muiden pakettien nykyiset testiskriptit sarjallisesti. Sen valinta
sulkee pois sekä juuren orkestroivan skriptin että jo testatun desktopin.
Tämän jälkeen tulevat nykyinen tyypitys, backendin/webin/desktopin käännökset sekä eristetyn
Linux-tarkistusprosessin valmistelun ja todellisen kokeen. Molemmat saavat
15 minuuttia, joten yhteinen enimmäisvara kasvaa 15:stä 30 koneminuuttiin.
Desktopin erottaminen ei muuta pakettien omia `pretest`-vaiheita tai siirrä
desktopin valmistelutuloksia toiseen työhön. Tarkat valinnat, niiden koko
alkuperäistä valikoimaa vastaava päällekkäisyydetön yhdistelmä ja kummankin
ryhmän omat pakolliset askeleet todennetaan ennen jaon hyväksymistä.

Kumpikin työ tekee saman versionmukaisen checkoutin ja lukitun
paketinhallinta-/riippuvuusvalmistelun itsenäisesti. Valmiita build-tavuja
ei siirretä töiden välillä. Molemmat käyttävät nykyistä ehdollista salattua
virhekeräystä sen omassa kolmen minuutin rajassa; sidonnat ovat
`core-tests-0` ja `core-verify-0`. Kerättävä sisältö ei laajene.
Koonti vaatii kummankin työn ja jokaisen sille kuuluvan vaiheen onnistumisen;
toisen työn vihreä vaihe ei korvaa puuttuvaa, peittynyttä tai ohitettua vaihetta.
Testien omat aikarajat, valmistelu, eristys ja uusintaehdot eivät muutu.
Jaon ajotodennus vaatii uuden revision CI:n; lähdetarkistus ei yksin hyväksy
sitä tai muuta ensimmäistä kokonaiskatkaisua onnistumiseksi.

Todellisen Linux-palveluketjun OS-perheen omistaa
[E2E-ympäristön kolmen työn rajaus](../architecture/e2e-test-environment.md#linux-ci).
Sama valmistelukomento ei tarkoita samaa runner-labelia: desktopin
`test-packages` säilyttää nykyisen labelinsa, `verify` käyttää palveluketjun
ympäristöä. Työnjako, pakolliset vaiheet ja kokonaisbudjetit eivät muutu.

## Palautustestin erillinen valmistelu

Omistajan hyväksymä pysyvä aikabudjetti koskee vain
[`desktopRestoreStartup.test.ts`](../../apps/desktop/src/main/desktopRestoreStartup.test.ts)-tiedoston
kolmea nimettyä yhdistelmätestiä:

- `does not replace a C selection changed during completion validation`
  saa kummallekin variantille (`revision` ja `package`) enintään kymmenen
  sekuntia. Näissä valmistelu sisältyy samaan testirungon aikarajaan.
- `uses fresh original authority after C pre-migration validation fails`
  säilyttää erillisen enintään viiden sekunnin valmistelun. Palautus
  tarkistuksineen saa enintään kymmenen sekuntia; vaiheiden yhteisbudjetti
  on siten enintään viisitoista sekuntia.

Testirunkojen yhteinen nimetty raja on `restoreStartupCompositionTimeoutMs`.
Muiden testien, sovelluksen operaatioiden tai CI:n kokonaisaikarajat eivät
muutu. Tämä ei ole yleinen lupa siirtää valmistelua testin aikarajan
ulkopuolelle tai kasvattaa aikarajoja.

Omistajan 26.10.2026 hyväksymä sama kymmenen sekunnin testiraja koskee
lisäksi vain kolmea W7.2:n yhdistelmätestiä samassa tiedostossa:

- `accepts deferred business through real main and FirstStart` vain
  varianteilla `passive: true, source-null: true` ja
  `passive: true, source-null: false`
- `settles the selected source-null replacement through real rollback
  before selector return` vain variantilla `completed`.

Näissä valmistelu, toiminta ja tarkistukset sisältyvät samaan testirungon
rajaan. Muiden saman testiryhmän varianttien oletusraja säilyy.
Tarkistuksia, elinkaaritukea, sovelluksen aikarajoja tai CI:n kokonaisrajoja
ei muuteta. Hyväksytyt mittaukset läpäisivät nämä tapaukset, mutta eivät yksin
selitä aiempia aikakatkaisuja eivätkä ole koko W7.2:n hyväksyntä.

Omistajan 26.10.2026 erikseen hyväksymä kymmenen sekunnin raja koskee
lisäksi vain seuraavia kahta W7.2:n yhdistelmätestiä:

- `selector candidate rollback main handoff` -ryhmän `validates ... with the
  existing cold owner before returning from the main callback` vain
  variantilla `rolledBack`, samassa main-testitiedostossa.
- `carries real switch recovery and acceptance receipts into main and W6
  without recapturing identity` tiedostossa
  [`workspaceFirstStartSelectedPersistence.test.ts`](../../apps/desktop/src/workspaces/update/workspaceFirstStartSelectedPersistence.test.ts).

Valmistelu, toiminta ja tarkistukset sisältyvät samaan rajaan. Muiden
varianttien, sovelluksen ja CI:n aikarajat sekä kaikki tarkistukset säilyvät.
Mittauskoe ei yksin selitä aiempia aikakatkaisuja tai sulje W7.2:ta.

Omistajan 28.10.2026 hyväksymä sama kymmenen sekunnin raja koskee lisäksi
`settles the selected source-null replacement through real rollback before
selector return` -yhdistelmätestin `releaseFailure`-varianttia.
Valmistelu, palautus ja lopputarkistukset sisältyvät samaan rajaan.
Sovelluksen ja CI:n aikarajat
sekä kaikki tarkistukset säilyvät. Rajattu mittaus läpäisi, mutta aiemman
aikakatkaisun syy jää avoimeksi eikä mittaus yksin hyväksy laajaa sarjaa.

Omistajan 30.10.2026 hyväksymä sama kymmenen sekunnin testiraja koskee
myös vain tämän yhdistelmätestin `contentFailure`-varianttia.
`completed`-variantin myöhemmän budjetin omistaa
[16 tapauksen kohta](#w75-current-sixteen-case-budgets); nämä kaksi
virhevarianttia säilyttävät kymmenen sekuntia.
Valmistelu ja kaikki sisältö-, omistajuus- ja sulkutarkistukset sisältyvät
rajaan. Sovelluksen, muiden testien ja CI:n aikarajat säilyvät.
Aiemmat aikakatkaisut eivät muutu tällä korjatuiksi tai hyväksytyiksi;
kohdetodennus ja yksi normaali Main-sarja vaaditaan erikseen.

Omistajan 30.10.2026 hyväksymä sama kymmenen sekunnin testiraja koskee
lisäksi vain `restarts selector return after the selected writer loses its
acknowledgement` -yhdistelmätestin `publishReturn`- ja `clearReturn`-variantteja.
Kummankin kaksi käynnistystä, valmistelu sekä kaikki tiedosto-, palautus- ja
sulkutarkistukset sisältyvät tähän rajaan. Sovelluksen, muiden testien ja
CI:n aikarajat säilyvät. Alkuperäinen aikakatkaisu jää avoimeksi; kahden
variantin kohdetodennus ja yksi normaali Main-sarja vaaditaan erikseen.

Omistajan 7.11.2026 hyväksymä sama kymmenen sekunnin testiraja koskee
lisäksi vain seuraavien neljän Main-yhdistelmätestin `replacement: true`
-variantteja samassa `desktopRestoreStartup.test.ts`-tiedostossa:

- `logs terminal preparation failure before a successful rollback relaunch`
- `uses cold content admission across actual forward moves`
- `checks fresh original content after writer stop before rollback`
- `keeps one restore owner from isolated rejection through stopped rollback`

Testien valmistelu, palautus ja kaikki lopputarkistukset kuuluvat samaan
rajaan. Näiden neljän yhteinen enimmäisvara kasvaa 20:stä 40 sekuntiin;
`replacement: false` -variantit säilyttävät viiden sekunnin oletusrajan.
Nykyinen testiapurin sulku sekä sovelluksen ja CI:n aikarajat säilyvät.
Yksi erikseen hyväksytty mittaus läpäisi alkuperäiset väittämät, mutta ei
selitä vanhojen aikakatkaisujen juurisyytä tai hyväksy niitä jälkikäteen.
Pysyvän muutoksen kohdetodennus ja yksi normaali Main-sarja vaaditaan.

Omistajan 8.11.2026 hyväksymä kymmenen sekunnin testiraja koskee vain
`desktopWorkspaceRecoveryObservation.test.ts`:n `publication handoff keeps
the selected last company and never rereads discovery after its own journal`
-yhteistestiä. Valmistelu, todellinen main-varaus, julkaisun valintasiirto,
kaikki neljä sisältövertailua, säilyvien tavujen tarkistukset ja sulku
kuuluvat samaan budjettiin. Muiden testien, sovelluksen ja CI:n aikarajat
säilyvät. Kertamittauksen läpäisy ei selitä aiempien viiden sekunnin
hylkäysten syytä tai korvaa pysyvän asetuksen kohde- ja vaikutustodennusta.

Samana päivänä hyväksytty kymmenen sekunnin raja koskee lisäksi vain kolmea
`workspaceDeletionPublication.test.ts`:n kontrollia:

- `hands the exact prejournal selection through the publisher once without changing payloads`
- `hands the exact prejournal selection through the command once without changing payloads`
- `keeps three independent finite authorities out of the original source and writes`

Valmistelu, julkaisun kaikki alkuperäiset tarkistukset, säilyvien tavujen
väittämät ja sulku kuuluvat samaan rajaan. Näiden kolmen yhteinen
enimmäisvara kasvaa 15:stä 30 sekuntiin; muut testit sekä sovelluksen ja
CI:n rajat säilyvät. Yksi hyväksytty vaihemittaus läpäisi alkuperäiset
väittämät, mutta ei selitä aiempaa vaihtelua tai hyväksy hylkäyksiä
jälkikäteen. Pysyvä asetus todennetaan yhdellä normaalilla kolmen
vaikutustiedoston sarjalla ilman mittausmuunninta.

Nykyisen ajoitusvaltuuden mukaan sama kymmenen sekunnin testibudjetti koskee
lisäksi vain saman tiedoston `initial publication cannot use a failed old
callback to poison the next publication` -yhdistelmätestiä. Se tekee kaksi
erillistä valmistelua ja julkaisuyritystä sekä tarkistaa molempien säilyvät
tavut ja päättyneet luentavaltuudet. Vaihemittaus todensi kaikkien alkuperäisten
väittämien valmistuvan, mutta kahden julkaisun yhteinen työ ylitti viiden
sekunnin oletusrajan. Testirunko, väittämät ja sulku säilyvät; vain tämä
nimetty testibudjetti muuttuu. Sovelluksen, muiden testien ja CI:n rajat
eivät muutu. Normaali kohde- ja tiedostotodennus vaaditaan ilman mittausta;
vanhat aikakatkaisut jäävät avoimiksi, eikä pidempi testi ole nopeuskorjaus.

Sama nimetty kymmenen sekunnin raja koskee myös tämän tiedoston kuutta
kokonaista julkaisijatapausta:

- `publishes the real %s source selection in the approved order without deleting data`
  vain varianteilla `active` ja `selector`.
- `rejects postpublication %s changes and preserves the committed journal`
  vain varianteilla `source`, `identity` ja `sideSlot`.
- `initial publication preserves the portless path without a writer-only fallback`.

Vaihemittaus erotti valmistelun, varsinaisen julkaisun ja loppuväittämät;
kaikki alkuperäiset tarkistukset valmistuivat, mutta julkaisutyö ylitti
viiden sekunnin oletusrajan. Vain näiden kuuden testitapauksen raja muuttuu:
väittämät, sulku sekä sovelluksen, muiden testien ja CI:n rajat säilyvät.
Koko julkaisijatiedosto varmennetaan ilman mittausmuunninta. Aiemmat hylkäykset
ja aikavaihtelun syyt jäävät avoimiksi; tämä ei ole tuotannon nopeuskorjaus.

<a id="w75-fixed-eight-case-budgets"></a>

Lukitun kahdeksan tapauksen kokonaiskeston kalibrointi perustelee lisäksi
seuraavat nimetyt testibudjetit. Mittaus sisälsi kaikki alkuperäiset
väittämät ja sulut; pysyvä asetus varmennetaan tavallisilla tiedostokomennoilla.

- `workspaceDeletionProcess.test.ts`: vain `cold restart joins a real terminated
  owner before:purgeAuthorized without replaying consent` ja `joins a real
  terminated owner and resumes the same file command in a fresh process
  (authorized)` saavat 90 sekuntia aiemman 60 sekunnin sijaan. Molemmat kattavat
  todellisen prosessikatkon ja uuden omistajan cold-jatkon. Muut myöhemmät
  nimetyt budjetit omistavat [seitsemän](#w75-current-seven-case-budgets) ja
  [16 tapauksen](#w75-current-sixteen-case-budgets) kohdat; oletusraja ei muutu.
- `workspaceDeletionPublication.test.ts`: `cleans only proven target metadata
  before capturing sources and preserves foreign metadata` saa 20 sekuntia
  aiemman kymmenen sijaan. Se yhdistää kohdemetadatan siivouksen ja uuden
  inventaarion julkaisun sekä vieraan aineiston loppuvertailun.
- Samassa tiedostossa 10 sekuntia aiemman viiden sijaan saavat
  `phase observation preserves publisher comparisons and journal bytes: %s`
  varianteilla `off`, `on`, `throwing`, `confines the inventory callback during
  source-owned wait: success` sekä `rejects a registry side slot added during
  the final inventory close`. `sourceFailure`-naapurivariantin raja ei muutu.

Budjetti jättää mitattuun kokonaiseen ketjuun perustellun liikkumavaran;
se ei poista tarkistuksia, muuta tuotannon tai CI:n määräaikoja eikä todista
nopeuskorjausta tai selitä aiempaa vaihtelua. Katkenneen mittausyrityksen
puuttuvat tulokset ja siivous sekä aiemmat aikakatkaisut säilyvät avoimina.
Testien nimet, järjestys, rungot, odotukset ja siivous säilytetään.
Näiden kahdeksan tapauksen yhteenlaskettu enimmäisvara kasvaa 155 sekunnista
250 sekuntiin; tämä ei ole kiinteä odotus eikä CI-työn kokonaisrajan nosto.

<a id="w75-fixed31-case-budgets"></a>

Erillisen lukitun 31 tapauksen kalibroinnin perusteella seuraavat nimetyt
yhdistelmätestit saavat alla olevat budjetit. Valmistelu, todellinen
tiedostotyö, kaikki loppuväittämät sekä omistetun työn päättyminen sisältyvät
samaan rajaan. Muut variantit säilyttävät nykyisen rajansa; oletusrajaa ei
muuteta yleisesti eikä aiempaan kahdeksan tapauksen joukkoon lisätä tapauksia.

- `desktopRestoreStartup.test.ts`: `captures cold admission and real service
  projections ($stage, cleanup failure: $cleanupFailure)` saa 10 sekuntia
  vain parilla `deleteAuthorization` / `true`. `publishes the recovery main
  selection before a controlled durable stop without rereading discovery`
  saa 30 sekuntia. `recovers an interrupted selector return through main: $0`
  saa 10 sekuntia vain arvoilla `returnNext` ja `registryReturnBackup`.
  `waits for candidate exit after $terminal from $state (historical duplicate:
  $duplicateLabel)` saa 10 sekuntia vain `cold import production wiring`
  -ryhmän parilla `completed` / `candidateValidated`, `duplicateLabel: true`.
  Vastaava creation-ryhmä ja muut yhdistelmät eivät muutu.
- `workspaceDeletionPayloadExecutor.test.ts`: `rejects concurrent execution
  and joins a pending rename before reporting owner loss` saa 10 sekuntia.
- `workspaceDeletionInventorySources.test.ts`: `orders more than one page
  from real owners without dropping or repeating a root: %s` saa 45 sekuntia
  molemmilla arvoilla `default` ja `recoveryProof`.
- `workspaceBackupImportColdFiles.test.ts`: `actual normal cold import
  remains byte-equivalent after discovery for %s` saa 10 sekuntia arvoilla
  `current`, `backup`, `next`, `backupNext`, `threeSlots`, `oversizedSibling`,
  `mixedOperations` ja `reversedTransition`.
- `workspaceDeletionRegistryPublication.test.ts`: `cold main actual service
  owner and native selection reject %s before mutation` saa 10 sekuntia vain
  arvoilla `heldBuild` ja `original`.
- `workspaceLegacyAdoptionPhaseSelection.test.ts`: `recovers a bound %s
  interruption with the same journal identity` saa 10 sekuntia arvoilla
  `empty`, `candidate` ja `published`.
- `workspaceDeletionPostClearReadSelection.test.ts`: `retains the %s path
  and evidence` saa 10 sekuntia vain arvolla `cold.present.v2`.
- `workspaceDeletionMetadataCleanup.test.ts`: `retires payloadless original
  %s proof metadata from a committed V2 purged fixture` saa 45 sekuntia vain
  arvolla `workspaceLegacyAdoption`. `preflight characterizes the approved
  transient observation difference` saa 10 sekuntia. `post-clear preserves
  returned %s slot before its read` saa 10 sekuntia vain arvolla
  `foreignWorkspace`.
- `workspaceDeletionManagementComposition.test.ts`: `preserves %s published
  slots without live handoff when final preparation loses its requester`
  saa 10 sekuntia vain arvolla `selector`.
- `workspaceReplacementRemnantEnumeration.test.ts`: `merges real 64/65-name
  directory pages with a controlled selection reader` saa 20 sekuntia.
- `workspaceActivationMigrationBindingIntegration.test.ts`: `publishes before
  snapshot and uses guarded real activation (selector: false)` saa 10 sekuntia
  ja `selector: true` -vastinpari 20 sekuntia.
- `workspaceSelectorManagementComposition.test.ts`: `keeps a late import-return
  failure sticky after the released lease and terminal callback` saa 10 sekuntia.
- `workspaceBackupImportCoordinatorFiles.test.ts`: `publishes real payload and
  registry bytes, retires metadata, then returns only after lease release`
  saa 10 sekuntia.

Näiden 31 tapauksen yhteinen enimmäisvara kasvaa 255 sekunnista 455 sekuntiin.
Kalibrointi todensi alkuperäisten tarkistusten valmistumisen; budjetti jättää
liikkumavaraa yhdistetylle tiedosto- ja elinkaarityölle poistamatta tarkistuksia.
Se ei osoita tuotannon nopeuskorjausta tai aiempien aikakatkaisujen syytä.
Sovelluksen, CI:n ja siivouksen rajat säilyvät. Pysyvä asetus varmennetaan
normaalissa kohde- ja tiedostosarjassa ilman koemuunnoksia tai komentorivin
timeout-poikkeusta; laajemmat nykyiset hyväksyntäportit säilyvät pakollisina.

<a id="w75-recovery-resume-test-budget"></a>

`desktopRestoreStartup.test.ts`:n `actual recovery startup resumes the existing
recovery exactly once with %s selection` saa lisäksi 10 sekuntia vain arvolla
`startup`. `injected`-vastinvariantin myöhemmän budjetin omistaa
[16 tapauksen kohta](#w75-current-sixteen-case-budgets). Todellisen
oletusvalinnan, palautuksen, uuden omistajuuden, tiedostovertausten ja hallitun
sulun sama ketju kuuluu tähän rajaan; sitä ei korvata injektoidulla valinnalla.
Alkuperäinen aikakatkaisu ja startup-virhehavainto säilyvät erillisinä,
eikä kohdeläpäisy ratkaise niiden syytä. Normaali parin todennus ja sitä
seuraava koko desktop-komento vaaditaan; ylimääräistä muuttumatonta
13 tiedoston uusintaa ei ajeta näiden lisäksi. Tämä yksittäinen budjetti
ei kuulu yllä olevaan 31 tapauksen joukkoon. Sovelluksen, muiden testien,
CI:n ja siivouksen rajat säilyvät.

<a id="w75-current-seven-case-budgets"></a>

13.11.2026:n normaalin desktop-ajon seitsemälle aikakatkaisseelle tapaukselle
tehtiin yksi erillinen, lähdesidottu valmistumismittaus. Kaikki alkuperäiset
väittämät ja sulut valmistuivat; tämä ei ratkaise vanhojen aikakatkaisujen
syytä. Delegoidulla testiajoitusvaltuudella vain seuraavat budjetit muuttuvat:

- `desktopRestoreStartup.test.ts`: `captures cold admission and real service
  projections ($stage, cleanup failure: $cleanupFailure)` saa 10 sekuntia
  myös yhdistelmille `deleteAuthorization/false`, `deleteCleanup/false` ja
  `deleteCleanup/true`. Neljännen variantin aiempi 10 sekuntia säilyy.
- Saman tiedoston `does not relaunch another workspace after rollback restores
  original database absence (replacement: %s)` saa 10 sekuntia vain arvolla
  `true`. Arvon `false` oletusraja säilyy.
- `workspaceBackupImportColdFiles.test.ts`: `actual normal cold import remains
  byte-equivalent after discovery for %s` saa 10 sekuntia myös arvolla
  `tornSibling`; muiden varianttien nykyiset rajat säilyvät.
- `workspaceDeletionInventorySources.test.ts`: `projects all ten roles once,
  excludes foreign sources, and preserves every source byte` saa 30 sekuntia
  aiemman 20 sekunnin sijaan.
- `workspaceDeletionProcess.test.ts`: `returns to the empty selector after a
  real process restart deletes the final faulty workspace` saa 90 sekuntia
  aiemman 60 sekunnin sijaan. Muiden prosessitapausten myöhemmät nimetyt
  budjetit ovat [16 tapauksen kohdassa](#w75-current-sixteen-case-budgets).

Näiden seitsemän yhteinen enimmäisvara kasvaa 105:stä 170 sekuntiin. Testin
valmistelu, todellinen työ, loppuväittämät ja nykyinen sulku sisältyvät samaan
rajaan. Testirungot sekä sovelluksen, CI:n ja siivouksen aikarajat säilyvät.
Käänteisvertailu, normaalin testivalinnan vertailu, tyypitys, kohdeajo ja
laaja integraatioportti vaaditaan erikseen; mittaus ei ole nopeuskorjaus
eikä normaali hyväksyntä. Tämä erä ei muuta kahdeksan tai 31 tapauksen
aiempia nimettyjä budjetteja tai sulje niiden ensihylkäyksiä.

<a id="w75-current-sixteen-case-budgets"></a>

Seuraavan normaalin desktop-kokonaisajon 16 aikakatkaisulle tehtiin yksi
erillinen lukittu valmistumismittaus. Alkuperäiset rungot ja kaikki väittämät
valmistuivat. Nykyinen cold-vaiheapuri erotti etenevän palautus-, tiedosto-
ja viimeistelytyön; tämä ei ratkaise alkuperäisiä viiveen syitä. Delegoidun
testiajoitusvaltuuden perusteella vain alla nimetyt 16 budjettia muuttuvat.

- `workspaceDeletionRemnantPreparation.test.ts`: `acknowledges exact payloadless
  %s slots and preserves every foreign slot` saa 10 sekuntia vain arvolla
  `profileInspection`; muut omistajat säilyttävät oletusrajansa.
- `workspaceDeletionMetadataCleanup.test.ts`: `post-clear returned chain
  includes outer close after %s` saa 10 sekuntia vain arvolla `undefined`.
  `post-clear detects %s payload after completed clear` saa 10 sekuntia
  arvoilla `persistent` ja `restored`. `post-clear detects %s cold selection
  after completed clear` saa 10 sekuntia vain arvolla `restored`.
  Näiden aiempi raja oli viisi sekuntia; naapurivariantit eivät muutu.
- `resolveActiveWorkspaceStartup.test.ts`: `discards a matching unpublished
  adoption root and relaunches before retrying adoption` saa 10 sekuntia
  aiemman viiden sijaan.
- `workspaceBackupImportColdFiles.test.ts`: `actual normal cold import
  remains byte-equivalent after discovery for %s` saa 10 sekuntia myös
  arvoilla `currentBackup` ja `currentNext`; muiden varianttien rajat säilyvät.
- `desktopRestoreStartup.test.ts`: `validates '%s' with the existing cold
  owner before returning from the main callback` saa 10 sekuntia myös
  arvolla `anchorReleaseFailure`. `actual recovery startup resumes the existing
  recovery exactly once with %s selection` saa 10 sekuntia myös arvolla
  `injected`. `recovers an interrupted selector return through main: $0`
  saa 10 sekuntia myös arvolla `completeReturn`. Näiden aiempi raja oli viisi.
  `settles the selected source-null replacement through real rollback before
  selector return ('%s')` saa 20 sekuntia vain arvolla `completed`, aiemman
  kymmenen sijaan. Muut saman ryhmän variantit säilyttävät kymmenen sekuntia.
- `workspaceDeletionProcess.test.ts`: `cold restart joins a real terminated
  owner %s without replaying consent` saa 90 sekuntia aiemman 60 sekunnin
  sijaan vain katkoilla `before:quarantined`, `after:quarantined`,
  `after:purgeAuthorized` ja `before:purged`. Näiden todellinen ensimmäisen
  lapsen katkaisu, uusi cold-omistaja, loppuväittämät ja molempien lasten
  sulku sisältyvät samaan rajaan. Muiden katkojen nykyiset rajat säilyvät.

Näiden 16 tapauksen yhteinen enimmäisvara kasvaa 305:stä 490 sekuntiin.
Mitattu valmistuminen perustelee rajatun liikkumavaran, ei suorituskykyvian
korjausta tai testin ulkopuolista häiriötä. Sovelluksen, CI:n, siivouksen ja
muiden testien aikarajat, kaikki turvaväittämät sekä alkuperäiset hylkäykset
säilyvät. Käänteisvertailu, vaikutustiedostojen kaikkien 788 testinimen ja
järjestyksen vertailu, tyypitys ja tavallinen kohdetodennus vaaditaan.
Mittaus tai osasarja ei korvaa normaalia desktop-kokonaiskomentoa.

<a id="w75-main-composition-test-budgets"></a>

Omistajan 8.11.2026 hyväksymä alkuperäinen 20 sekunnin testiraja koski vain
`desktopRestoreStartup.test.ts`:n `publishes the recovery main selection
before a controlled durable stop without rereading discovery` -yhteistestiä.
Sen nykyisen rajan omistaa [31 tapauksen nimetty budjetti](#w75-fixed31-case-budgets).
Sen nykyinen valmistelu, todellinen journalijulkaisu, hallittu jatkon
hylkäys, tiedostoväittämät ja sulku sisältyvät samaan testibudjettiin.
Tämä testi ei väitä suorittavansa fyysistä poistoa.

Samalla hyväksytty kymmenen sekunnin raja koskee samassa tiedostossa vain
kahta aiemmin mitattua varianttia:

- `uses original cold admission across startup rollback` vain `replacement: true`.
- `retires the observed cold import binding through main` vain `rootPublished`.

Vastinvariantit `replacement: false` ja `prepared` säilyttävät viiden sekunnin
oletusrajan. Alkuperäinen päätös kasvatti näiden kolmen nimetyn tapauksen
yhteisen enimmäisvaran 15:stä 40 sekuntiin; myöhempi nimetty muutos yllä
koskee vain recovery-julkaisijaa. Kaikki alkuperäiset testirungot, väittämät, testin
omistajuus ja siivous sekä muiden testien, sovelluksen ja CI:n rajat säilyvät.
Kohdetodennus ja yksi normaali Main-sarja vaaditaan ilman mittausmuunninta.
Kertamittausten läpäisy ei yksin sulje alkuperäisiä hylkäyksiä eikä hyväksy
koko W7.5:n integraatiota.

Omistajan 31.10.2026 antaman rajattujen testibudjettikorjausten valtuuden
perusteella kymmenen sekunnin raja koskee myös vain
`workspaceRemnantBindingEnumeration.test.ts`:n
`reads more than one page without dropping other companies or side slots`
-yhdistelmätestiä. Sen 65 sidontaa, muiden yritysten tiedot ja kaikki
sivuslotit luetaan oikeilta tiedostoilta. Valmistelu ja jälkitarkistukset
sisältyvät samaan rajaan. Muut testit, sovelluksen määräajat ja CI:n
kokonaisrajat säilyvät. Mittaus osoitti työn valmistuvan, mutta viiden
sekunnin hylkäyksiä ei merkitä korjatuiksi; vaikutusalueen sarja vaaditaan
erikseen. Testin keskeytys peruuttaa valtuuden, alkuperäinen lukutyö
odotetaan loppuun ja epäonnistumisen aineisto säilytetään.

Saman rajatun valtuuden perusteella kymmenen sekunnin budjetti koskee vain
`workspaceActivationMigrationBindingIntegration.test.ts`:n `publishes before
snapshot and uses guarded real activation (selector: true)` -tapausta.
Valmistelu, todellinen sidonta-/aktivointiketju ja jälkitarkistukset kuuluvat
samaan budjettiin. `selector: false` ja neljä virhetapausta säilyttävät
aiemman rajansa. Sovelluksen ja CI:n aikarajoja ei muuteta. Ensimmäinen
laajan sarjan viiden sekunnin aikakatkaisu säilyy avoimena; erillinen
valmistuva mittaus ei todista sen syytä tai laajan sarjan hyväksyntää.

Saman rajattujen testibudjettikorjausten valtuuden perusteella W7.4:n uusien
inventaarioyhdistelmätestien budjetit ovat seuraavat. Ne eivät muuta
sovelluksen määräaikoja, muiden testien rajoja tai CI:n kokonaisrajoja.

- `workspaceDeletionInventorySources.test.ts`:n `projects all ten roles
  once, excludes foreign sources, and preserves every source byte` saa
  20 sekuntia. Mukana ovat kaikki kymmenen roolia, vieraat lähteet, oikeat
  tiedostotavut ja luennan jälkeinen tuore lähdevertailu.
- Saman tiedoston `orders more than one page from real owners without
  dropping or repeating a root` -testin alkuperäisen 30 sekunnin rajan korvaa
  [nykyinen nimetty budjetti](#w75-fixed31-case-budgets). Valmistelu, 17 operaation
  68 juurta, workspace-rivi, kaksi avainsivua ja täydellinen EOF-vertailu
  kuuluvat samaan testiin. Yksityinen mittaus on erillinen todiste;
  nimetty testi on läpäistävä myös tavallisessa vaikutusalueen sarjassa.
- `workspaceReplacementRemnantEnumeration.test.ts`:n `merges real
  64/65-name directory pages with a controlled selection reader` -testin
  alkuperäisen 10 sekunnin rajan korvaa [nykyinen nimetty budjetti](#w75-fixed31-case-budgets).
  Se todentaa oikeiden nimisivujen yhdistämisen ohjatulla
  omistajavalinnalla, eikä korvaa edellisen testin oikeaa omistajaketjua.
- Omistajan 31.10.2026 erikseen hyväksymän
  `workspaceDeletionPublication.test.ts`:n `cleans only proven target
  metadata before capturing sources and preserves foreign metadata` -testin
  alkuperäisen 10 sekunnin rajan korvaa [nykyinen nimetty budjetti](#w75-fixed-eight-case-budgets).
  Valmistelu, metadatan omistajakohtainen siivous, täydellisen
  inventaarion ja poiston aloituskirjauksen julkaisu sekä jälkivertailut
  kuuluvat samaan budjettiin; tästä kohdasta ei johdeta muiden testien rajoja.
- Omistajan 2.11.2026 hyväksymä E:n neljän julkaisukokeen 10 sekunnin
  budjetti koskee `workspaceDeletionRemnantPreparation.test.ts`:n tapauksia
  `publishes selected original proof through all three comparisons without
  a physical metadata row`, molempia `retains initial-next when selected
  %s changes during the backup read` -variantteja (`original`, `foreign`)
  sekä `rejects a selected original replacement after publication and
  retains committed-current`. Valmistelu, nykyisen julkaisijan kolme
  vertailua, alkuperäisjournalin ja sidonnan natiivi identiteetti sekä
  hylkäyksen jälkeen säilyvät tavut kuuluvat samaan budjettiin. Saman
  tiedoston sivutus- ja ennakkosiivouskontrollit säilyttävät oletusrajansa.
  Aiemman koefixturen väärän budjettipoikkeuksen ajo ei ole hyväksyntänäyttöä.
- `workspaceDeletionPayloadExecutor.test.ts`:n koko fyysisen vaiheketjun
  onnistumistesti, fyysisen poiston ja rekisteri-/metadata-/terminal-vaiheen
  yhteinen ketjutesti, kolme `moveAck`-/`unlinkAck`-/`phaseAck`-kuittauskatkoa
  sekä kaksi `before`-/`after`-journaljulkaisukatkoa saavat kukin enintään
  30 sekuntia saman rajattujen testibudjettikorjausten valtuuden nojalla.
  Valmistelu, alkuperäinen julkaisu, kolme journal-vaihesiirtoa, mahdollinen
  katkenneen suorituksen jatko ja pysyvän lopputilan sekä säilyvien tavujen
  tarkistukset kuuluvat samaan yhdistelmätestiin. Rinnakkaisen aloituksen
  ja keskeneräisen siirron sulkutesti säilyttää viiden sekunnin rajansa.
  Ensimmäinen viiden sekunnin hylkäys säilytetään; mittaus tai budjettimuutos
  ei yksin todista aikaisempaa viivettä korjatuksi tai koko W7.4:ää hyväksytyksi.

- `workspaceDeletionMetadataCleanup.test.ts`:n 17 nimettyä yhdistelmätestiä
  saavat kukin 30 sekuntia saman rajatun testibudjettivaltuuden perusteella.
  Budjettiin kuuluvat todellisten journalien, rekisterin ja sitoutuneen
  inventaarion valmistelu, journal-ennen-sidontaa-ketju, katkenneen siivouksen
  uusi valinta ja säilyvien tavujen vertailu. Mukana ovat neljä omistajaa,
  kuittaus-/native-poisto-/sync-katkot, muuttunut sidonta, vieras tai
  inventaarioon sitomaton metadata, myöhemmän journalin ristiriidan
  hylkäys ennen ensimmäistä siivousta, palannut payload sekä keskeneräisen
  omistajaportin sulku. Tavallisen käytön, muiden testien, sovelluksen ja
  CI:n aikarajat säilyvät. Nämä tiedostokatkot eivät korvaa oikean
  prosessikatkon tai mainin valtuusketjun näyttöä.
- Omistajan 4.11.2026 antaman Goal-valtuuden perusteella saman tiedoston
  `preflight keeps retirement, second-read, clear and post-clear guards distinct`
  -yhdistelmätesti saa 10 sekuntia. Valmistelu, todellinen metadatasiivous,
  kaikki viiden tarkistusvaiheen väittämät ja säilyvien tavujen vertailu
  sisältyvät tähän rajaan. Rajattu vaihemittaus todensi työn ja kaikkien
  väittämien valmistumisen, mutta aiemmat viiden sekunnin aikakatkaisut
  säilyvät avoimina. Muut testit, sovelluksen määräajat, CI:n kokonaisrajat
  säilyvät. Rooliketjun erillistä nykyistä budjettia ei muuteta tällä
  poikkeuksella. Budjettimuutos ei
  osoita sovelluksen nopeutumista tai hyväksy vaikutusalueen sarjaa.
- Omistajan 4.11.2026 jatkovaltuuden perusteella saman tiedoston uusi
  `post-clear stops before the next real key after a returned payload`
  -yhdistelmätesti saa 10 sekuntia. Koko valmistelu, oikean poistokutsun
  jälkeinen payloadin paluu, seuraavan kohdeavaimen estyminen sekä
  säilyvien tavujen vertailu sisältyvät tähän rajaan. Yksi hyväksytty
  vaihemittaus läpäisi alkuperäiset väittämät. Aiemmat viiden sekunnin
  aikakatkaisut jäävät avoimiksi; muiden testien, sovelluksen ja CI:n
  aikarajat säilyvät. Rooliketjun erillistä nykyistä budjettia ei muuteta
  tällä poikkeuksella.
- Omistajan 2.11.2026 erikseen hyväksymä alkuperäinen 30 sekunnin budjetti
  koski saman metadata-tiedoston seitsemää uutta E-yhdistelmätestiä:
  `retires payloadless original %s proof metadata from a committed V2
  purged fixture` neljällä omistajalla (`workspaceImport`,
  `workspaceLegacyAdoption`, `workspaceReplacement`, `workspaceActivationMigration`),
  `resumes a V2 original backup-slot acknowledgement cut through a fresh
  metadata owner`, `rejects returning payload after original and binding
  retirement instead of completing from proof alone` ja `preserves
  original-current when payload returns during the final activation alias
  read`. Näistä vain `workspaceLegacyAdoption` käyttää nyt [uutta nimettyä budjettia](#w75-fixed31-case-budgets);
  muiden kuuden raja säilyy 30 sekunnissa. Valmistelu, oikeat slotit, mahdollinen uusi metadata-omistaja ja
  säilyvien tavujen vertailu kuuluvat samaan budjettiin. Synteettinen
  purged-fixture ei korvaa main-/cold-käynnistystä tai prosessikatkoa.
  Kuuden ensimmäisen tapauksen aiemmat viiden sekunnin hylkäykset säilyvät;
  budjettimuutos ei yksin todista niiden syytä. Muiden testien, sovelluksen
  ja CI:n rajat eivät muutu eikä tämä anna uusia automaattisia nostoja.
- `workspaceDeletionFinalization.test.ts`:n nimetyt loppuvaiheen
  yhdistelmätestit saavat kukin 30 sekuntia saman rajatun valtuuden nojalla.
  Nykyisen `publishes terminal current before inventory retirement and
  clears the journal last` -ketjun v1- ja alkuperäistodisteellinen v2-variantti
  käyttävät samaa testikohtaista rajaa. Uudet proof-only-payloadin kielteiset
  kontrollit säilyttävät viiden sekunnin oletusrajan.
  Valmistelu, oikeat journalin julkaisukatkot, uuden valinnan tekeminen,
  inventaarion tekninen loppusiivous ja viimeisen journalin poisto sekä
  säilyvien tavujen vertailu sisältyvät samaan rajaan. Alkuperäisen syyn,
  valitun tiedostoidentiteetin ja keskeneräisen työn regressiot eivät
  muuta sovelluksen tai CI:n aikarajoja. Tiedostokutsuissa aiheutettu katko
  ei korvaa prosessikatkoa, main-kytkentää tai paketoitua todennusta.
- `workspaceDeletionTerminalMetadataReadSelection.test.ts`:n vain uusi
  `preserves foreign binding bytes and identity across the whole terminal chain`
  -testi saa omistajan erillisellä hyväksynnällä 10 sekuntia. Valmistelu,
  terminal-inventaarion ja journalin loppusiivous sekä vieraan yrityksen
  sidonnan tavujen ja identiteetin vertailu sisältyvät rajaan. Tiedoston
  muiden testien oletusraja sekä sovelluksen ja CI:n rajat säilyvät.
  Aiemmat aikakatkaisut jäävät avoimiksi; budjetti ei todista niiden syytä.
- `workspaceDeletionPayloadExecutor.test.ts`:n kuusi `shared command`
  -ketjutestiä saavat kukin 60 sekuntia saman rajatun valtuuden nojalla.
  Sama nykyinen fixture valmistaa tiedostot ja käyttää yhteistä
  publish/resume-komentoa: koko poisto ja lopputiedon toimitus, muuttunut
  aloitussidonta, terminal-kuittauskatkon jatko sekä keskeneräisen vaiheen
  sulku ja päällekkäisen komennon esto. Valmistelu, kaikki vaiheet,
  mahdollinen jatko, lopputiedon vastaanottajan virheellinen tai asynkroninen
  vastaus ja säilyvien tavujen vertailu sisältyvät rajaan.
  Muiden testien, sovelluksen ja CI:n aikarajat eivät muutu. Uusi
  omistajaolio ei yksin todista prosessikatkoa tai cold-admissionia.
- `desktopRestoreStartup.test.ts`:n kolme `W7.4 actual main deletion chain`
  -tapausta saavat kukin 60 sekuntia saman rajatun valtuuden nojalla.
  Valmistelu, mainin ja palvelun sama huoltovaraus, yhteisen komennon
  todelliset tiedostovaiheet, requesteristä irrotettu jatko, loppusiivous
  ja normaali sammutus sisältyvät rajaan. Vanhojen testien budjetit eivät
  muutu. Fixture käyttää näissä tapauksissa oikeita tiedostoidentiteettejä;
  Electron-prosessi ja käyttöjärjestelmälukko ovat edelleen ohjattuja
  testirajoja, eivät native- tai prosessikatkon näyttöä.
- `workspaceDeletionProcess.test.ts`:n neljä nimettyä prosessikatkotapausta
  saavat kukin 60 sekuntia saman rajatun testibudjettivaltuuden nojalla.
  Valmistelu, nykyisen komennon oikea lapsiprosessi ja käyttöjärjestelmävaraus,
  nimetty katkaisuvaihe, todettu poistuminen, uuden prosessin jatko sekä
  säilyvien tiedostotavujen vertailu sisältyvät samaan rajaan. Tietokantaa
  tai Electronia ei avata. Authorized-katkon ja viimeisen vikatilaisen
  yrityksen jatko käyttävät nykyistä mainin cold-adapteria ja sen oikeaa
  delete-leasea; kaksi myöhempää katkoa säilyttävät suoran komentojatkon.
  Tapauksia tai niiden budjetteja ei lisätty. Cold-adapterin kaksi
  aikakatkaisua sekä korjausrevision yksi nimetty authorized-hylkäys
  säilyvät avoimina, eivät onnistuneina prosessitodisteina.
  Tämä ei korvaa täydellisen main-startupin, mainin I/O:n,
  tarkistusprosessin tai paketoidun sovelluksen erillistä todennusta.
  Muiden testien, sovelluksen ja CI:n aikarajat säilyvät. Epäonnistuneen
  tai kesken jääneen testin aineistoa ei poisteta, ja jokaisen käynnistetyn
  lapsen sulku odotetaan ennen testijuuren siivousta.
  Fixturen nykyinen yksityinen sulkuraportti säilyttää myös vanhemman
  odotukset keskeytyshetkellä, vastaanotettujen tapahtumien nimet sekä
  todellisen `close`-koodin ja signaalin. IPC-sisältöjä ei kopioida tähän
  havaintoon. Valmistumisviesti, `exit` ja `close` erotetaan toisistaan;
  havainto ei yksilöi lapsen sisäistä kutsua tai todista natiivivarauksen
  vapautumista. Paikallinen raportti ei yksin todista salattua CI-toimitusta.
- `workspaceDeletionFailureEvidenceOpenPgp.test.mjs`:n sisäinen
  Vitest-ajuri saa 90 sekuntia aiemman 30 sekunnin sijaan, koska se ajaa
  nyt vanhan tarkistinvirheen lisäksi uuden, enintään 60 sekunnin
  poistoprosessitapauksen ja niiden sulun. Vanha tarkistinvirhetesti
  säilyttää viiden sekunnin rajansa ja ulompi OpenPGP-koe 240 sekuntia.
  Lisäys ei muuta tuotannon tai CI:n aikarajoja eikä oikeuta uusintaan.
  Omistajan 5.11.2026 hyväksymä jako erottaa sisäisen monirajaisen
  virheketjutestin kolmeen itsenäiseen viiden sekunnin vastuutestiin:
  adapterit ja valmistelu, metadatan jälkiluku sekä terminal-/inventaarion
  loppusiivous. Tämän osan yhteisvara kasvaa viidestä 15 sekuntiin;
  sisäisen ajurin 90 sekunnin, loppukoukun kahden sekunnin ja ulomman
  salauskokeen 240 sekunnin rajat säilyvät. Kaikki nykyiset virherajat,
  alkuperäisen poikkeuksen identiteetti, säilyvien tavujen ja sulun
  väittämät sekä jokaisen ryhmän todellinen projektio ja salaus-/purku
  säilytetään. Jokainen ryhmä omistaa virheolionsa ja testisidontansa;
  kaikkien ryhmien tietueet ja alkuperäiset tavut tarkistetaan erikseen.
- `workspaceDeletionRolesCommand.test.ts`:n uusi kaikkien roolien
  yhdistelmätesti käyttää [omistavan kohdan nykyistä budjettia](#rooliketjun-yhdistelmätestin-aikabudjetti).
  Samaan budjettiin kuuluvat
  kymmenen roolia, vanhan layoutin kaikki 13 sallittua jäsentä, 23 rivin
  aloitusjulkaisu, yhteinen fyysinen jatko ja kaikkien säilyvien tavujen
  jälkivertailu. Muiden testien tai tuotannon ja CI:n rajoja ei muuteta.
  Ensimmäinen kokonaisajo ylitti silloisen 180 sekunnin rajan ja säilyy hylättynä;
  rajattu tarkistuskutsujen mittaus ei korvaa koko ketjun hyväksyntää.

- Omistajan 4.11.2026 hyväksymä kymmenen sekunnin budjetti koskee vain
  `workspaceDeletionMetadataCleanup.test.ts`:n kolmea uutta tapausta:
  `second binding observation expires before independent strict clear`,
  `second binding stable selection transient is distinguished from the next full guard`
  ja `second binding strict clear still runs for emptyDirectory after empty observation`.
  Valmistelu, todellinen siivous, loppuväittämät ja säilyvien tavujen vertailu
  kuuluvat samaan rajaan. Muiden varianttien, sovelluksen ja CI:n rajat sekä
  kaikki turvatarkistukset säilyvät; aiempia hylkäyksiä ei suljeta tällä päätöksellä.
- Omistajan myöhempi 4.11.2026 hyväksyntä rajaa saman kymmenen sekunnin
  budjetin vain kahteen uuteen saman tiedoston yhdistelmätestiin:
  `second binding read distinguishes transient payload before strict removal`
  ja `second binding strict clear still runs for missingDirectory after empty observation`.
  Alkuperäiset loppuväittämät ja turvavartijat säilyvät. Tämä ei muuta
  persistent-payload-varianttia, muita testejä, sovellusta tai CI:n rajoja
  eikä ole 23 kohteen ketjun suorituskykyhyväksyntä.

Kertautuva alku- ja juuriluentatyö on rajattu ennen näiden budjettien
mitoitusta. Ensimmäiset aikakatkaisut säilytetään; uusi testibudjetti ei
yksin osoita niitä korjatuiksi. Myös näissä testeissä keskeytys peruuttaa
valtuuden, alkanut työ odotetaan loppuun ja epäonnistunut aineisto säilyy.

Omistajan saman Goalin kattavan jatkovaltuuden perusteella vain
`workspaceDeletionPreparation.test.ts`:n
`joins authenticated export rereading with the real inventory and authorized journal publication`
saa kymmenen sekuntia. Valmistelu, aito backup-kuittaus, inventaario,
aloitusjulkaisu, säilyvien tavujen loppuväittämät ja sulku kuuluvat samaan
budjettiin. Rajattu vaihemittaus erotti aidon ketjun valmistelusta ja
siivouksesta; läpäisy ei sulje aiempaa aikakatkaisua tai todista
suorituskykyvikaa korjatuksi. Muiden testien, sovelluksen ja CI:n rajat sekä
kaikki turvaväittämät säilyvät. Rooliketjun erillistä nykyistä budjettia
ei muuteta tällä poikkeuksella.

Sama kattava jatkovaltuus hyväksyy vain uuden
`workspaceDeletionMetadataCleanup.test.ts`:n
`post-clear stops before the next real key after a returned payload`
-yhdistelmätestin kymmenen sekunnin budjetin. Kahden aidon kohdeavaimen
valmistelu, poiston estyminen ja säilyvien tavujen loppuvertailu sisältyvät
samaan rajaan. Tämä ei laajenna muiden jälkilukutestien rajoja eikä osoita
koko poistoketjun suorituskykyä.

Molempia vaiheita seuraa sama nykyinen testikohtainen elinkaarituki. Pelkkä
valmistelun onnistuminen ei oikeuta aineiston poistamista. Valmistelun tai
testirungon aikakatkaisun jälkeen yhteiset resurssit vapautetaan vasta työn
todella päätyttyä, ja epäonnistumisen sekä myöhäisen työn tiedostot säilytetään.
Oikeat journal-luennat, sisältö- ja omistajuustarkistukset säilyvät.
Testi valmistuu niiden toteutuessa, ei odotusajan täyttyessä. Jaon tai
uuden aikabudjetin läpäisy ei yksin osoita aiemman aikakatkaisun juurisyytä
korjatuksi. Hyväksyntänäyttöä ylläpidetään
[M1-suunnitelman jatkamiskohdassa](../architecture/release-0.3.0-m1-preparation-plan.md#jatka-tästä).

## Ensivirhe, uusinta ja rajattu poikkeus

Testirunneria edeltävä native-käännös ei tuota Playwright-testin virhettä.
Windows-Electronin nimetyn valmistelujobin erikseen hyväksytty käännösote
käyttää [nykyistä salattua toimitusta](../architecture/ci-encrypted-evidence.md#testiperheiden-virheaineisto).
Sen puuttuminen erotetaan testin tuloksesta; yleinen valmistelukoodi ei
todista kääntäjän alkuperäistä syytä. Muiden työkalujen raakakeräystä ei
avata tällä rajauksella eikä onnistuneesta valmistelusta kerätä otetta.

Tämä on yhteinen käytäntö paikallisille testeille ja CI:lle. Se ei korvaa
testiperheen omia hyväksyntäehtoja tai muuta required check -asetuksia.
Tavoite on rajata tutkimus ja mahdollistaa turvallinen eteneminen, ei
selittää jokaista historiallista hylkäystä ennen muuta kehitystä.

### Ensivirheen aineisto

Säilytä ensimmäisen epäonnistumisen nykyiset todisteet ennen uusintaa:
lähderevisio, todellinen checkout, testitapaus, suoritusyritys (`attempt`),
käynnistyssukupolvi ja paketin identiteetti siltä osin kuin ne koskevat ajoa.
Erota alkuperäinen virhe, viimeinen havaittu vaihe, siivoustulos sekä
aineiston puuttuminen toisistaan. Uusi yritys ei saa korvata ensivirheen
hakemistoa, eikä aineisto kuulu buildin tyhjentämään hakemistoon.

### Alkuperäinen testivirhe oletuksena

Synteettisen testin odottamaton epäonnistuminen kuuluu oletuksena nykyiseen
yksityiseen virhetiedon keräykseen. Käytä testirunnerin raportointikytkentää
sekä nykyistä salattua toimitusta, älä rakenna testikohtaista loggeria.
Säilytä rajattu alkuperäinen viesti, kutsupino ja syyketju sekä testin ja
suoritusyrityksen sidonta. Tunnetut salaisuudet peitetään. Onnistuneen testin
odotettu poikkeus ei ole uusi raportoitu testivirhe.

Jos omistava sovellus- tai harness-raja muuttaa poikkeuksen turvalliseksi
koodiksi, testirunner ei enää pysty palauttamaan alkuperäistä poikkeusta.
Tällainen raja tarjoaa sen nykyiselle yksityiselle havaitsijalle **ennen**
muunnosta. Yhteinen raportointi hoitaa testiperheen muut testit; jokaiseen
testitapaukseen ei lisätä omaa keräyskutsua. Uuden muunnosrajan mukana
todennetaan myös havaitsijan kytkentä, ei vain virhekoodi.

D2:n salaisuusbrokerin nykyinen synteettinen fixture kytkee alkuperäisen
poikkeuksen havaitsijan ennen turvallista koodimuunnosta. Ote toimitetaan
vain odottamattomasta testihylkäyksestä nykyisellä runner-liitännällä;
odotettu virhetesti ei tuota uutta virheraporttia. Sama virheketju todistetaan
`test:ci`-regressiolla ja `installer:test:encrypted-evidence`-komennon
OpenPGP-purkukokeella. Tavalliseen käyttäjäprofiiliin ei kytketä raakakeräystä.
Tämä ei todista alempien adapterien jo hävittämän syyn tai pakkokatkaisun
talteenottoa: keräyksen kattavuus ilmoitetaan todennetun rajan mukaan.

Tukiviennin `supportBundleCapability` tarjoaa synteettiselle testille
nykyisen pyynnön ensimmäisen poikkeuksen ennen turvallista IPC-virhettä.
Havaitsija kytketään vain testikoostamisessa; sen virhe tai puuttuminen
ei muuta käyttäjätulosta. Alkuperäistä poikkeusta ei säilytetä IPC:stä
heitettävän `Error`-olion `cause`-kentässä, koska se voisi vuotaa konsoliin.
Nykyinen `workspaceDeletionFailureEvidenceOpenPgp`-koe vaatii alkuperäisen
viestin, pinon ja syyketjun puretusta salatusta paketista sekä julkisen
tulosteen poissulun. Käyttäjän sanitoitu tukipaketti pysyy tästä erillisenä.

HTTP:n F/R15-raja käyttää `createHttpRequestFailureCapture`-testifixtureä
ennen Honon turvallista muunnosta. Anna fixture nykyisen testin kontekstista
`createApp`-option `httpRequestFailureObserver`-kenttään tai saman HTTP-rajan
kohdetestiin. Se toimittaa ensimmäisen syyn vain testin epäonnistuessa.
`fHttpFailureEvidence`-regressiot vertaavat kytkemätöntä kontrollia, odotettua
virhettä, havaitsijan häiriötä ja puuttuvaa tallennusta; OpenPGP-koe tarkistaa
puretut alkuperäiset tavut sekä testin ja suoritusyrityksen sidonnan.
Heitetyn merkkijonon sisältö kulkee nykyisessä rajatussa viestikentässä;
puuttuvaa pinoa tai syyketjua ei keksitä. Tuotanto ei kytke tätä fixtureä.

Diagnosticsin `diagnostic-read`-variantti käyttää oikeaa tiedostolukijaa ja
sen nykyistä lukuvirheen havaitsijaa ennen turvallista vastausmuunnosta.
OpenPGP-koe varmentaa alkuperäisen viestin, pinon ja syyketjun puretusta
paketista; pelkkä `unavailable`-vastaus ei ole keräyksen todiste. Sivutuksen
jatkotila ei laajenna kerättävän aineiston tai julkaisun rajoja.

Julkisen testiraportoinnin hyväksyttyä sisältöä ei laajenneta.
Käyttöliittymä ja tuotannon diagnostiikka käyttävät edelleen turvallisia
koodeja. Tämä oletus ei hyväksy kokonaisten
ympäristömuuttujien, profiilien, tietokantojen, pyyntösisältöjen tai
muistivedosten keräystä. Keräyksen rajat ja toimitusketju määritellään
[salatun aineiston sopimuksessa](../architecture/ci-encrypted-evidence.md).
Sopimuksen mukainen uuden testin kytkentä ei vaadi erillistä lupaa;
sisällön, säilytyksen tai julkaisurajan laajentaminen vaatii päätöksen.

Todista ketju pakotetulla virheellä: alkuperäinen poikkeus löytyy oikeasti
puretusta salatusta paketista, julkinen tuloste pysyy turvallisena ja testi
pysyy epäonnistuneena. Varmenna myös virhe raportoinnissa, puuttuva aineisto
ja onnistuneen polun säilyminen. Prosessin pakkokatkaisu, levyn virhe tai
runnerin katoaminen voi estää tallennuksen tai toimituksen; puuttuvaa
alkuperäistä syytä ei päätellä yleisestä koodista eikä väitetä tallennetuksi.

Electron development -muunnosrajan nimetty Windows-koe on
`pnpm --filter @eky/e2e e2e:electron:evidence`. Se käyttää nykyistä fixtureä,
oikean entrypointin hallittua exit 1:tä ja nykyistä OpenPGP-testitoimitusta.
Sisäinen testihylkäys on kokeen odotettu syöte, ei tavallisen CI:n ohitus.
Kokeen onnistuminen vaatii alkuperäisen viestin, pinon ja syyketjun puretuista
tavuista sekä erillisen puun/portin siivoustodisteen. Tavallisen onnistuvan
startupin ja restartin regressiot säilyvät; tämä ei korjaa vanhaa timeoutia.

Hiljainen odotus ei välttämättä tuota poikkeusta. Käytä ensin omistavan
testiruntimen olemassa olevia vaihe-, prosessi- ja toimitushavaintoja;
pelkkä timeout ei nimeä syytä. Workspace-asentimen hyväksytty
[ikkunahavainto](../architecture/ci-encrypted-evidence.md#asentimen-rajattu-ikkunahavainto)
täydentää tätä aukkoa nykyisessä MSI-seurannassa, ilman testikohtaisia
lokittajia. Myös tällainen havainto todennetaan omistajuuden, keskeytyksen
ja oikean salaus/purku-ketjun kautta ennen varsinaista Windows-koetta.

### Keräyksen ja toimituksen rajat

Nimetyn synteettisen RM-ajoituskokeen erillinen
[onnistumisraportin poikkeus](../architecture/ci-encrypted-evidence.md#nimetyn-rm-ajoituskokeen-onnistumisraportti)
ei avaa yleistä onnistuneiden testien keräystä. Mittaustulos, sen salattu
toimitus ja alkuperäisen MSI-hylkäyksen hyväksyntä ovat erillisiä portteja;
myöhäistä tai tyhjää havaintoa ei hylätä vain keräyksen käynnistämiseksi.

Kerää ongelman vaiheeseen sopiva rajattu aineisto nykyisillä välineillä:
testiraportti, prosessin tulosteet, trace tai erikseen perusteltu vedos.
Kaikkea raakadataa ei kerätä oletuksena. [Testinkirjoittajan vianetsintäreitti](e2e-test-authoring-guide.md#kun-testi-epäonnistuu)
erottaa selaimen, Electronin ja packaged-ajon. Pelkkä trace-asetus ei takaa
valmista jälkeä prosessin tai runnerin pakkokatkaisussa.
Nykyiset [julkaisurajat](../architecture/security-principles.md#omistajan-tietojen-julkaisuraja)
säilyvät: synteettinen business-data ei tee istuntotunnisteista, raakavirheistä
tai konekohtaisista tiedoista julkisia. Uusi keräys ei saa lisätä estävää
kirjoitusta tai rajaamatonta kuittausodotusta kriittiselle polulle.

Rajattu [salattu CI-tutkimuspaketti](../architecture/ci-encrypted-evidence.md)
on erikseen hyväksytty toimitusreitti Windowsin workspace-testin nimetyille
tiedostoille sekä Windowsin ja Linuxin testiperheiden rajatulle ensivirheen
aineistolle. Se ei avaa yleistä raakajulkaisua eikä korvaa testin tulosta.
Purkuavaimen käyttöönotto ja yhden vuorokauden sisällä tapahtuva yksityinen
talteenotto on varmistettava ennen reitin käyttöä.

### Rajattu vianrajaus ennen uusintaa

Punainen tai jumittuneelta näyttävä CI-ajo tutkitaan ensin rajatusti:

1. Varmenna palvelusta ajon, suoritusyrityksen, jobin ja askeleen todellinen
   tila. Pelkkä hiljainen loki ei todista jumiutumista. Käynnissä olevan tai
   tilaltaan epävarman ajon rinnalle ei käynnistetä uusintaa; noudata nykyistä
   aikaraja-, katkaisu- ja siivousmenettelyä.
2. Säilytä ensivirhe ja vertaa lokia juuri suoritetun revision job-määrittelyyn
   sekä kutsuttuun koodiin. Erota sovellusvirhe, testiharnessin virhe,
   valmisteluhäiriö ja puuttuva havainto; älä oleta vikaa vain testiin.
3. Hyödynnä saatavilla olevaa GitHubin tekoälyn virheselitystä, kuten
   `Explain problem`, yhtenä hypoteesina. Tarkista sen nimeämä job, vaihe,
   tiedosto ja aikaraja alkuperäisistä lähteistä ennen korjausta. Selitys ei
   yksin todista juurisyytä tai oikeuta aikarajan nostoa. Toiminnon puuttuminen
   ei estä vianrajausta tai alla sallittua uusintaa. Yksityisiä lokeja,
   purettua tutkimusaineistoa tai salaisuuksia ei lähetetä sille tämän ohjeen
   nojalla; nykyiset julkaisu- ja käyttöoikeusrajat säilyvät.
4. Jos selvä syy löytyy, tee hyväksyttyyn rajaukseen kuuluva korjaus ja sen
   regressiotesti. Uusintaa ei käytetä tunnetun vian korjaamisen korvikkeena.
   Jos syy jää tämän tarkistuksen jälkeen avoimeksi, käytä tarvittaessa alla
   sallittua yhtä uusintaa. Sitä varten ei edellytetä loputonta tutkimusta,
   uutta diagnostiikkakerrosta tai ennalta todistettua infrastruktuurivikaa.

### Hyväksytyn työn testausvaltuus

Omistajan 1.11.2026 täsmennys: hyväksyttyyn tehtävään kuuluvia rajattuja
kohdetestejä, synteettisiä kokeita ja niiden nykyisen tiedonkeruusopimuksen
mukaista diagnostiikkaa ei kysytä erikseen uudelleen hyväksyttäviksi.
Nimeä silti kokeen kysymys, rajaus, aineiston säilytys ja seurannan omistaja.
Valtuus kattaa saman työpaketin teknisen vianrajauksen, osoitetut korjaukset
ja niiden muuttuneeseen vaikutusalueeseen kohdistuvan todennuksen myös yöllä.
Uusi tekninen havainto ei yksin ole uusi lupaportti. Kohdeajot seuraavat
[checkpoint-kadenssia](#checkpoint-pohjainen-testikadenssi); pakolliset
integraatio-, packaged-, PR- ja main-portit säilyvät oikeissa kohdissaan.
Hyväksytyn kokonaisuuden sopimuksen säilyttävä lähdekytkentä ja sen
tarkistukset kuuluvat [samaan työpakettivaltuuteen](workflow.md#pienissä-paloissa-eteneminen),
eivät erilliseen rutiinilupaan. Kirjaa ehdollinen kytkentä ja nimetty
natiiviajo rajoineen suunnitelmaan nykyisen
[testausvaltuuden](workflow.md#suunnitelman-sisältö-ja-hyväksyntä) mukaisesti,
ilman uutta lupaa tavalliseen valmisteluun tai suunnitelman sisäiseen ajoon.
Testin tilapäinen ja perusteltu pysyvä ajoitusmuutos kuuluvat
[aikabudjettiohjeen](#testin-tuotannon-ja-cin-aikabudjetit) valtuuteen.
Kertamittaus ei itsessään hyväksy tuotantokytkentää, uutta aineistolajia
tai muuta hyväksyntäehdon muutosta. Alla oleva uusintaraja ja muut erilliset päätösportit säilyvät;
testausvaltuus ei tarkoita uusintoja vihreään asti.
Eristetyn turvallisuusvertailun ja uuden sovelluskytkennän hyväksyntäraja
on [nykyisessä hyväksyntäkohdassa](workflow.md#suunnitelman-sisältö-ja-hyväksyntä).

### Enintään yksi uusinta

Ensimmäisen hylkäyksen jälkeen pääagentti voi tehdä yhden rajatun
diagnostisen uusinnan ilman erillistä lupaa, kun ajaminen kuuluu hyväksyttyyn
tehtävään. Lupa koskee myös rajatun vianrajaamisen jälkeen avoimeksi jäänyttä
syytä; kysymys voi olla, toistuuko sama hylkäys samassa vaiheessa puhtaassa
ympäristössä. Valitse kyseinen testi tai pienin nykyisen työnkulun tukema
job sen pakollisine riippuvuus- ja koontivaiheineen, ei koko matriisia
varmuuden vuoksi. Ennen ajoa nimetään kysymys, sama lähde ja sama valmis paketti,
aineiston säilytyspaikka sekä seurannan omistaja. Pakettia ei rakenneta
uudelleen uusintaa varten. Uusinta tehdään tuoreessa eristetyssä ympäristössä
tai vasta varmennetun siivouksen jälkeen. Epävarman vanhan ympäristön
aineistoa tai omistajuustodistetta ei poisteta.

Nykyinen automaattinen Playwright-retry sekä ihmisen tai agentin käsin
käynnistämä uusinta lasketaan samaan yhden uusinnan rajaan;
sen jälkeen ei tehdä lisäksi job-, workflow- tai paikallista uusintaa
saman hylkäyksen vuoksi. Ennalta sovitut vakaustoistot ovat eri asia, mutta
niilläkään ei korvata hylättyä yritystä. Tuloksen luokittelu keskeyttää saman
kokeen lisätoiston, ei hyväksyttyyn työhön kuuluvaa vianrajausta. Uuteen
erottavaan havaintoon tai kontrolliin perustuva tutkimus sekä osoitetun
korjauksen todennus ovat sallittuja nykyisen tehtävä-, aineisto- ja
turvasopimuksen puitteissa. Nimeä tutkimuskysymys, päätökseen vaikuttava
odotettu havainto, pienin koe sekä työjakson työ- ja ajobudjetti. Budjetin
lopussa arvioi tiedon lisääntyminen; jatka uudella perustellulla kysymyksellä
tai muulla hyväksytyllä työllä ilman uutta rutiinilupaa, älä muuttumattomalla
toistolla. Pelkkä kokeen uusi nimi, lokituksen lisääminen ilman erottavaa
kysymystä tai asiaan liittymätön commit ei nollaa uusintarajaa.
Näyttöön perustuva korjaus ja sen nimetty todennus eivät ole saman lähteen
uusinta. Tutkimuskoe ei ole hylätyn hyväksyntäajon korvaava läpäisy;
kriittisen hyväksyntäehdon muuttaminen pysyy erillisenä päätöksenä.

Uusinta ei ole hyväksyntä: toisella yrityksellä läpäisevä testi on edelleen
epävakaa, ellei alkuperäistä estettä osoiteta testin ulkopuoliseksi
infrastruktuurihäiriöksi. Pelkkä timeout, paikallinen läpäisy tai runnerin
kuormitusepäily ei todista tätä. Todennettu infrastruktuurihäiriö kirjataan
erikseen, mutta korvaavan ajon on silti täytettävä nykyiset hyväksyntäehdot
samalle lähteelle ja paketille. `failOnFlakyTests` säilyy CI:ssä; sitä ei
poisteta yleisesti eikä hylättyä ajoa nimetä jälkikäteen onnistuneeksi.
Kirjaa ensimmäisen yrityksen hylkäys, uusinnan tulos ja avoin syy erikseen.
GitHubin vihreä uusintatulos ei yksin muuta tätä hyväksyntäpäätöstä. Uusinnan
salliminen ei muuta merge-, julkaisu- tai kriittisten testien vaatimuksia.

### Määräaikainen kehityspoikkeus

Omistaja voi hyväksyä nimetylle ei-kriittiselle testipuutteelle rajatun
poikkeuksen, jotta siitä riippumaton ominaisuustyö voi jatkua. Päätökseen
kirjataan testitapaus, näyttö ja avoin syy, riskin perustelu, sallittu
kehitystyö, vastuuhenkilö, korjaustehtävä, täsmällinen päättymispäivä sekä
uudelleenarvioinnin ehto. Tiedot kuuluvat työn omistavaan suunnitelmaan,
eivät uuteen rinnakkaiseen poikkeusjärjestelmään. Yleinen lupa käyttää tätä
menettelyä ei hyväksy yksittäistä poikkeusta.

Tietoturvaa, yrityseristystä, tietokannan tai palautuksen eheyttä, tarkkaa
asennettua sisältöä tai epävarmaa prosessisiivousta ei ohiteta tällä
menettelyllä. Luokittelematon kriittisen polun aikakatkaisu ei ole
ei-kriittinen poikkeus. Poikkeus ei tarkoita testin läpäisyä, required checkin
ohitusta, merge-lupaa tai julkaisuvalmiutta. Se raukeaa määräpäivänä tai
vaikutusalueen laajentuessa. Julkaisu- ja main-portit todennetaan erikseen;
niiden muuttaminen vaatii oman nimenomaisen päätöksen.

## Testien Sijainti

Yksikkö- ja komponenttitestit pidetään lähtökohtaisesti testattavan tiedoston
vieressä.

Esimerkiksi:

```text
invoiceRowFormState.ts
invoiceRowFormState.test.ts
```

Kun toteutus siirtyy moduulin sisällä, sen testi siirtyy mukana. Yksikkötesteille
ei luoda juureen toteutusrakennetta peilaavaa yleistä `tests/`-kansiota.

Laajemmat integraatio- ja sopimustestit sijoitetaan selkeästi nimettyihin
vastuualueisiin, jos kokonaisuus ei kuulu yhdelle tiedostolle tai moduulille.

Desktopin workspace-lähdekoodirajojen testit käyttävät
[`inspectBoundarySourcesForTest`-lukijaa](../../apps/desktop/src/workspaces/boundarySourceTestSupport.ts).
Se lukee enintään kahdeksan tiedostoa kerrallaan ja odottaa aloitetun erän
loppuun ennen lähdejärjestyksessä tehtävää synkronista tarkistusta tai
alkuperäisen virheen välitystä. Kukin rajatesti omistaa edelleen
tiedostojoukon, poissulut, import-tulkinnan ja kielletyt riippuvuudet.
Lukijan [regressiot](../../apps/desktop/src/workspaces/boundarySourceTestSupport.test.ts)
todentavat rinnakkaisuusrajan, virheen säilymisen ja tyhjän/vajaan erän.
Apuri noudattaa nykyistä `*TestSupport.ts`-poissulkua tuotantobuildista;
se ei ole sovelluksen tiedosto-API tai uusi testiruntime.

Usean kerroksen system-, selain- ja Electron development -E2E-testit kuuluvat
`apps/e2e`-workspaceen. Hardened packaged-artifactin smoke-testit säilyvät
desktop-paketin omistuksessa.

Uuden tai muuttuvan E2E-testin käytännön lukureitti on
[testinkirjoittajan pikaohje](e2e-test-authoring-guide.md): oikea fixture,
synteettinen eristys, kanoninen ajokomento ja ensivirheen näyttö.
[Tekninen runtime-sopimus](../architecture/e2e-test-environment.md) ja
[kattavuusmatriisi](../architecture/r0-e2e-test-matrix.md) pysyvät omistavina
ohjeina; pikaohje ei luo uutta testitasoa tai hyväksyntäpoikkeusta.

Yleistä `test-utils`-kaatopaikkaa ei luoda. Toistuva testi-infrastruktuuri
irrotetaan vasta todelliseen tarpeeseen ja nimetään vastuun mukaan.

Testi-infrastruktuurissa noudatetaan lisäksi seuraavia vastuurajoja:

- yksi prosessipuu saa yhden timeout- ja emergency cleanup -omistajan
- scenario worker ei saa rakentaa fixtureä tai omistaa supervisorin cleanupia
- build, prosessiajo, postcondition-verifiointi ja fixture-cleanup ovat eri
  vastuita
- sama immutable fixture rakennetaan kerran yhtä hyväksyntämatriisia varten
- stdout ja stderr ovat diagnostiikkaa, eivät readiness- tai terminal-
  kontrolliprotokolla
- pitkä testi pilkotaan vain tunnistettujen vastuiden perusteella, ei rivimäärän
  vuoksi
- testiä ei poisteta ennen kuin sen suojaama invariantti on nimetty ja
  korvaava testi on vihreä samalla commitilla

Windows installer -harnessin tavoiterakenne ja migraatio määritellään
`docs/architecture/windows-installer-acceptance-harness-v2.md`-dokumentissa.

V2.8:n riskiluokituksen ja tulosten yhdistämisen kohdesopimukset ajetaan
kanonisesta lähdejuuresta komennolla `pnpm test:ci`. Repositoryjuuren
`.github/scripts/` omistaa vain CI-politiikan, ei skenaarioita, niiden
prosesseja tai artifactien rakentamista. `ci-cadence-contracts.yml` todistaa
sopimukset Linuxissa ja Windowsissa sekä kutsuu nykyiset V2-workflowit saman
validoidun riskisuunnitelman mukaan. Vakaa `V2 acceptance` vaatii saman ajon
ja yrityksen kaikki valitut jobit, toistot ja pakolliset testivaiheet; pelkkä
matriisin osittainen onnistuminen ei riitä. Main-, ajastettu ja manuaalinen
release-valmistelun ajo säilyvät täysinä. Feature-push ei toista PR:n V2-matriisia.
Hyväksytty cutover poisti korvatut W6-komennot ja niiden suorat CI-jobit.
`ci.yml` toimii saman riskisuunnitelman reusable corena; suora feature-push tai
PR ei käynnistä sen rinnalle toista raskasta matriisia. Säilyvät rakentajat,
fixturet ja turvallisuustarkistukset on nimetty V2-suunnitelman siirtokartassa.
Katselmoitu V2-integraatio on yhdistetty normaalilla PR-menettelyllä mainiin,
ja required checkit ovat `V2 acceptance` sekä `Audit dependencies`.
Strict-ajantasaisuus, PR-vaatimus ja muut suojaukset säilyvät. Merge-commitin
oma täysi ajo on erillinen julkaisuehto: sen hylkäystä ei korvaa aiempi
PR-vihreys. Ajantasainen hyväksyntätila on kanonisessa V2-suunnitelmassa.

Dokumentaatiomuutoskaan ei ohita riskiluokitusta. Nykyisen
[riskiluokittimen](../../../.github/scripts/ciRiskPolicy.mjs) ja
[controllerin](../../../.github/workflows/ci-cadence-contracts.yml) mukaan:

| Muutos tai tapahtuma | Vaadittu valinta |
| --- | --- |
| Tavallinen `eky_software/docs/**/*.md`, pois lukien alla olevat politiikkaohjeet | `verify`, `systemSecurity`, `webCritical`, yksi toisto |
| Vain riskiluokittimen `FAST_BROWSER_SCENARIO_PATHS`-listan nimetyt asiakasselaintestit | `verify`, `systemSecurity`, `webCritical`, yksi toisto |
| Muut `apps/e2e/`-polut, myös uudet skenaariot, fixturet, raportointi ja konfiguraatio | Nykyinen compatibility-valinta: kaikki 11 perhettä, yksi toisto; alla nimetyt yhteiset politiikka-/pakettitiedostot vaativat täyden valinnan |
| Mikä tahansa `AGENTS.md`, `.github/**`, tämä testauskäytäntö tai Windows-harnessin ohje | Kaikki 11 perhettä, kaksi toistoa |
| `apps/e2e/experiments/processOwnership/README.md` | Compatibility-riski: kaikki 11 perhettä, yksi toisto |
| Tuntematon polku, puuttuva/epätäydellinen vertailu tai tyhjä muutoslista | Täysi portti, kaksi toistoa |
| Main-push, ajastettu tai manuaalinen controller-ajo | Täysi portti, kaksi toistoa |

Sekamuutoksessa tiukin luokitus määrää. Nopea portti ajaa oikeat sopimus-,
build- ja system/web-testit; se ei tarkoita pelkkää dokumenttilinkkien linttiä.
Täysi portti säilyttää paketti-, palautus-, prosessi- ja fault-vaatimukset.
I/R30:n hyväksytty rajaus koskee vain riskiluokittimen täsmällistä
`FAST_BROWSER_SCENARIO_PATHS`-listaa, ei koko selaintestihakemistoa.
Lista on luokittimen omistama; nimeäminen ei tee uudesta testistä kevyttä.
Listatun testin vastuun muutos vaatii riskikartan tarkistuksen samassa työssä.
Yhteisen tukikoodin muutos tai siirron toinen polku säilyttää korkeamman
riskin. Mainin, ajastuksen ja manuaaliajon täydet portit eivät kevene.
[Audit-workflow](../../../.github/workflows/dependency-security.yml) käynnistyy
jokaisesta mainiin kohdistuvasta PR:stä. Sen main-push on erikseen
polkusuodatettu: pelkkä dokumenttimuutos ei automaattisesti käynnistä
Auditia mainissa. Ajastettu tai manuaalinen Audit on oma ajonsa. Puuttuvaa
ajoa ei merkitä läpäistyksi eikä toisen revision tulosta käytetä uuden
revision todisteena. Vaaditut PR-tarkistukset ja mainin omat soveltuvat
portit varmennetaan nykyiselle revisiolle; tämä taulukko ei muuta politiikkaa
tai GitHubin asetuksia.

V2.5:n omistajan hyväksymä vaihekohtainen ympäristöraja käyttää kahta
eristettyä Windows CI -consumeria samalle build-once-artifactille kahden
paikallisen packaged-ajon sijaan. Paikalliset sopimustestit ja muut vaiheelle
sovitut portit säilyvät pakollisina. Rajaus ei muuta testien turvallisuusehtoja,
epäonnistuneiden ajojen tuloksia, muiden vaiheiden hyväksyntää tai release-
portteja. Täsmällinen sopimus ja revision näyttö ovat samassa V2-suunnitelmassa.

Omistaja on hyväksynyt vastaavan rajauksen erikseen myös V2.6:n ja V2.7:n
vaihehyväksyntään. Kumpikin vaihe tarvitsee omat kaksi eristettyä GitHub
Windows -consumeriaan, jotka käyttävät saman producerin samoja varmennettuja
artifact-tavuja ensimmäisellä yrityksellä. Paikalliset sopimustestit,
fail-closed-tulokset, single-link-tarkistus, profiilin muuttumattomuus ja
tarkka cleanup säilyvät. Tämä ei hyväksy vaiheita etukäteen eikä muuta koko
V2:n käyttöönotto- tai julkaisuportteja.

Koko V2:n käyttöönotolle on tämän jälkeen hyväksytty erillinen ympäristöpäätös:
kaksi täydellistä normaalia GitHub-kierrosta samasta lopullisesta
integraatiorevisiosta korvaa aiemmat kaksi paikallista täyttä MSI/release-
kierrosta. GitHub-kierroksia vaaditaan yhteensä kaksi, ei neljää. Paikalliset
soveltuvat testit, sopimustestit, typecheck ja build säilyvät. Testiperheitä,
skenaarioita, toistoja, turvallisuus- tai siivousvaatimuksia ei poisteta.
Tarkka sopimus, required-check-vaihdon ehdot ja merge-commitin oma portti
ovat kanonisessa V2-suunnitelmassa; vanhojen ajokierrosten osia ei yhdistetä
uuden revision hyväksynnäksi.

Edellä kuvattu kahden kokonaiskierroksen ehto koski V2:n alkuperäistä
käyttöönottoa. Se ei lisää jokaiseen myöhempään dokumentointi-PR:ään kahta
uutta PR/main-kierrosta. Nykyisen riskisuunnitelman toistot ja saman
revision PR/main-hyväksyntä säilyvät sellaisinaan.

Testiraportin julkaisuraja määräytyy
`docs/architecture/security-principles.md`-dokumentista. Omistajan koneen
ohjelma-, ajuri- ja ympäristöhavainnot sekä yksityiskohtaiset paikalliset
mittaukset pidetään Gitistä ohitettuina; niitä ei kopioida yhteiseen
suunnitelmaan, PR:ään tai CI-artifactiin edes ilman nimiä tai polkuja.
Julkinen hyväksyntätila ja avoimet testisopimukset raportoidaan silti
rehellisesti. Yksityisyys ei muuta epäonnistunutta tai varmentamatonta ajoa
onnistumiseksi. Diagnostiikan lupa ei anna lupaa tulosten julkaisemiseen.

## Tiedostoidentiteetti Testeissä

Kun testin sopimus on binääristen `Buffer`-tavujen täsmällinen yhtäsuuruus,
käytä koko puskurin `equals`-vertailua ja tarkista sen totuusarvo. Yleistä
olioiden syvävertailua ei tarvita jokaiselle tavulle erikseen. Eri pituuden
ja muuttuneen loppupään pitää edelleen hylätä vertailu; kyse ei ole
näytteestä, toleranssista tai sisältötarkistuksen vähentämisestä.

Packaged-, installer-, rollback- ja release-fixturet muodostavat itsenäiset
tiedostotavut. Lähdepuun `out`-hakemistoa, hyväksyttyä MSI:tä tai muuta
release-artifactia ei hardlinkata fixtureen, koska linkitys muuttaa myös
lähdetiedoston filesystem-identiteettiä ja voi rikkoa strict runtime-
validoinnin. Artifactin byte-identtisyys todistetaan hashilla ja inventaariolla,
ei yhteisellä inode-/file-id-identiteetillä.

Hardlink on sallittu vain rajatussa tiedostojärjestelmätestissä tai
tuotantosopimuksessa, jossa atominen no-overwrite-linkitys on nimenomaan
toiminnon semantiikka. Tällöin lähde, kohde, containment, linkkimäärä,
same-volume-ehto, rollback ja virhetilat validoidaan erikseen. Turvallisuustesti
saa luoda haitallisen hardlinkin todistaakseen torjunnan, mutta se ei saa käyttää
sitä release-payloadin monistamiseen.

V2.5:n `WindowContract.exe`-GUI-fixturen omistajan hyväksymässä sopimuksessa
ulkopuolinen ajonaikainen linkkimäärän muutos on erillinen havainto, ei yksin
ikkunan sulkemistestin hylkäys. Alkuperä, kanoninen polku ja testijuurisidos,
regular-file-tyyppi, symlink-raja, root/file-id, koko, SHA-256 sekä toiminta- ja
cleanup-tulokset tarkistetaan edelleen. Tämä ei salli harnessin tekemää
executable-hardlink-kloonausta eikä muuta tuotannon tai release-artifactin
linkkipolitiikkaa. Rajaus ja näyttö ovat samassa V2-harness-suunnitelmassa;
vendor-allowlistiä ei lisätä normaaleihin testeihin.

## Mitä testataan aina

Lisää testit aina, kun muutos koskee:

- laskutusta
- rahasummia
- ALV-laskentaa
- laskun tiloja
- käyttöoikeuksia
- domain-logiikkaa
- validointia
- audit trailia
- tietomallin muunnoksia
- kriittisiä työnkulkuja
- release- ja update-manifestin kanava-, identity-, koko-, hash- ja
  allekirjoitustilan rajoja sekä muuttuneita tavuja

Paikallisen allekirjoittamattoman pilotin testeissä todistetaan lisäksi, että
`unsigned-prototype` hyväksytään vain `pilot`-kanavalla, `stable` torjutaan,
symlinkit ja tuntemattomat kentät torjutaan eikä samaa versiota hyväksytä eri
tavuille. Testit eivät saa nimetä hash-todistetta publisher-luottamukseksi.

## Yksikkötestit

Yksikkötestit sopivat erityisesti:

- domain-funktioille
- laskentafunktioille
- validointisäännöille
- permission-säännöille
- mapper-funktioille
- puhtaille apufunktioille

Domain-kerroksen pitää olla helposti yksikkötestattava.

## Integraatiotestit

Integraatiotestejä tarvitaan, kun useampi kerros toimii yhdessä.

Esimerkkejä:

- backend handler -> service -> repository
- API-kutsu ja tietokantakirjoitus
- käyttäjän oikeuksien tarkistus backendissä
- laskuluonnoksen luonti hyväksytyistä riveistä

Integraatiotestit eivät saa käyttää tuotantodataa.

## Frontend-testit

Frontendissä testataan erityisesti:

- käyttäjän kriittinen työnkulku
- lomakkeen validointi
- virhetilojen näyttö
- käyttöoikeuksien vaikutus näkymään
- tärkeät painikkeet ja toimintopolut
- varattu-tila, kaksoispainallus, peruutus, aikakatkaisu ja turvallinen
  uudelleenyritys muuttuvan toiminnon sivuvaikutusten mukaan
- ilmoitusten fokus, näppäimistökäyttö ja status/alert-esitys sekä ero tyhjän,
  vanhentuneen, osittaisen ja epäonnistuneen tuloksen välillä

Frontendin käyttöoikeustesti ei korvaa backendin käyttöoikeustestiä.

## Turvallisuustestit

Testaa turvallisuuskriittiset tilanteet:

- käyttäjä ei saa nähdä toisen yrityksen dataa
- käyttäjä ei saa tehdä toimintoa ilman oikeutta
- frontendistä lähetetty väärä data hylätään backendissä
- token puuttuu tai on virheellinen
- yritysrajaus `companyId` toimii oikein
- käyttäjän lähettämää `companyId`-arvoa ei luoteta backendin yrityskontekstina
- liian pitkät arvot, väärät tyypit ja sallitut rajat ylittävät numerot hylätään
- SQL-, otsake-, polku- ja lokiinjektion kannalta relevantit syötteet käsitellään turvallisesti
- API ei palauta toisen yrityksen tietoja tai käyttötapaukselle tarpeettomia arkaluonteisia kenttiä
- turvallinen virhevastaus ei paljasta stack tracea, SQL:ää, tiedostopolkuja tai salaisuuksia

Jos autentikointi, permission-malli tai audit trail ei ole vielä toteutettu, testi ei saa teeskennellä niiden olevan kunnossa. Rajaus dokumentoidaan ja toteutusta käytetään vain hyväksytyssä local development -tilassa synteettisellä datalla.

## Automaattinen CI-Tarkistus

V2:n GitHub Actions -kytkentä ajaa testit ja staattiset tarkistukset pull
requesteissa riskisuunnitelman mukaan sekä täysinä `main`-pusheissa,
ajastetusti ja käsin käynnistetyissä kokonaisajoissa. Feature-push ei aja
PR:n rinnalle toista raskasta matriisia. `ci.yml` on kutsuttu core-työnkulku,
ei erillinen `antsa`- tai PR-triggeri. Sen erillinen käsikäynnistys
`electron_diagnostic=true` valitsee sekä `Windows Electron critical E2E`-
että `Windows packaged smoke and recovery` -työn. Ensimmäinen ajaa nykyiset
79 development-tapausta ja erillisen käynnistyshavainnon kytkentätestin.
Jälkimmäinen rakentaa yhden pilot-paketin, ajaa tavallisen smoken,
pakettiruntimen valmistelun, nykyisen supervisor-buildin ja viisi
pakettitapausta tässä järjestyksessä. Smoke välittää alkuperäisen
manifestipinin saman työn sarjalle ja loppuvarmennukselle; sarja ei paketoi
uudelleen eikä siirrä pin-sidontaa toiseen työhön.
Riskisuunnitelmassa `electronCritical` valitsee development-työn ja
`packageSmoke` pakettityön. Valittuna kumpikin työ ja kaikki viisi
pakettivaihetta, myös supervisor-build, ovat koonnille pakollisia.
Windowsin Electron-development-työn kokonaisraja on 45 minuuttia ja
pakettityön 35 minuuttia, yhteensä enintään 80 runner-minuuttia.
Kumpikin valmistelee oman ympäristönsä. Development-työn aiempi 35 minuutin
raja keskeytti 75. tapauksen. Myöhemmässä ajossa Playwrightin 30 minuutin
sarjaraja tuli vastaan 40 minuutin työn sisällä.
Vain GitHubin `electron-development`-projektin `@critical`-sarjan kutsu
asettaa Playwrightin kokonaisrajaksi 35 minuuttia. Paikallinen komento
käyttää tavallista 30 minuutin rajaa. Sarja ajetaan yhdellä workerilla.
Ensimmäisen ikkunan 30 sekunnin raja, testikohtaiset rajat, siivous ja
CI:n yksi uusinta säilyvät. Uusinnalla läpäisevä testi hylkää sarjan
(`failOnFlakyTests`).
Molemmilla on nykyinen enintään kolmen minuutin ehdollinen salattu
virhekeräys, erillisillä `core-electron-0`- ja `core-packaged-0`-sidonnoilla.
Natiivikäännöksen raakalokipoikkeus pysyy vain development-työn sidonnassa.
Työnjaon aiemman integraation hyväksyntä löytyy [M1:n tilasta](../architecture/release-0.3.0-m1-preparation-plan.md#jatka-tästä).
Sen aiemmat hylkäykset tai puuttuvat sulkutodisteet eivät muutu korjatuiksi;
uusi lähderevisio tarvitsee edelleen omat porttinsa.
Tämä rajattu diagnoosi ei tuota `V2 acceptance` -tulosta eikä korvaa normaalia
kokonaiskierrosta. Reusable-kutsun pakollinen riskisuunnitelma säilyy;
myös manuaalinen V2-kokonaisajo käyttää sitä muuttumattomana.

### Workspace-paketoinnin valmistelutestit

Omistajan 14.11.2026 hyväksymä jako säilyttää alkuperäisen
`installer:test:encrypted-evidence`-komennon kaikki 11 tiedostoa,
ajojärjestyksen, runner-liput ja raportoinnin täysille käsiajoille.
Workspace-CI käyttää samaa tiedostojoukkoa kahdessa nykyisessä työssä:

- `workspace_artifact_contracts` ajaa kymmenen tiedoston
  `installer:test:encrypted-evidence:core`-valinnan muiden nykyisten
  sopimustestiensä rinnalla. Vain `scripts/packagedSmokeFailureEvidence.test.mjs`
  on erotettu tästä valinnasta.
- `workspace_artifact_producer` ajaa koko erotetun tiedoston komennolla
  `installer:test:packaged-smoke-driver`. Pakollinen järjestys on riippuvuuksien
  valmistelu → ajuritesti → WiX-restore → build → tavujen varmennus → upload.
  Testin virhe estää paketin rakentamisen; ehtoa tai virheen ohitusta ei lisätä.

Nykyiset kytkentätestit varmentavat täyden 11 tiedoston joukon, kahden
CI-valinnan erillisyyden ja täydellisyyden sekä väärän järjestyksen eston.
Koonti vaatii core-askeleen sopimustyössä ja ajuriaskeleen tuottajassa;
puuttuva, kahdentunut, väärän työn, ohitettu tai epäonnistunut askel ei kelpaa.
Kumpikin komentovalinta säilyttää nykyisen `--test-concurrency=1`-rajan
ja Node-virheraportoijan. Koko testitiedoston väittämiä tai testirajoja ei muuteta.

Jaossa ei lisätä CI-työtä: sopimustyön 10 minuutin, tuottajan 30 minuutin
ja sen build-askeleen 22 minuutin rajat säilyvät. Myös `workflow_call`-,
`workflow_dispatch`- ja diagnostinen `artifact_only`-polku säilyttävät saman
ennen buildia tehtävän tarkistuksen ja nykyiset riippuvuudet. Salattu keräys
käyttää kunkin työn omia nykyisiä sidontoja. Jaon korjatun lähteen ajonäyttö
ja alkuperäisten kokonaiskatkaisujen avoimet rajat kirjataan M1:een;
työnjako ei yksin todista nopeutta, siivousta tai hyväksyntää.

CI:n vähimmäisportti on:

```text
pnpm install --frozen-lockfile
pnpm test
pnpm typecheck
pnpm --filter @eky/backend build
pnpm --filter @eky/web build
pnpm --filter @eky/desktop build
```

Pull requesteissa, `main`-pusheissa ja käsin käynnistetyissä workflow-ajoissa
CI ajaa lisäksi eristetyn system security E2E -joukon ja Chromiumin kriittiset
web-käyttäjäpolut. Electron- ja Windows-perheet valitaan samasta suljetusta
riskisuunnitelmasta; täydet main-, ajastetut ja manuaaliset ajot säilyvät.

CI täydentää paikallista testausta, mutta ei korvaa sitä. Muutos testataan
paikallisesti ennen commitia silloin, kun paikallinen ympäristö sen sallii.

AI ei raportoi PR:ää, mergeä tai julkaisuehdokasta valmiiksi pelkän
käynnistyneen workflow-ajon perusteella. Jos AI on pushannut tai mergeyttänyt
muutoksen, sen pitää tarkistaa juuri pushatun PR-commitin vaaditut ajot ja
mergeämisen jälkeen juuri syntyneen `main`-commitin vaaditut push-ajot loppuun
asti. Punainen, peruttu, flaky tai kesken oleva ajo pitää raportoida
avoimeksi. Siihen nojaavaa seuraavaa vaihetta ei aloiteta; riippumaton
kehitystyö voi jatkua vain [hyväksytyllä määräaikaisella poikkeuksella](#määräaikainen-kehityspoikkeus).

CI:

- käyttää lukittua lockfilea
- ei käytä tuotanto- tai henkilötietoja
- ei tarvitse sovelluksen salaisuuksia nykyisessä testiputkessa
- saa vain työn tarvitsemat GitHub-oikeudet
- käyttää GitHub Action -toiminnoille lukittuja commit-SHA-versioita
- ei tee deployta eikä kirjoita liiketoimintadataa

Päivittäinen ja käsin käynnistettävä `Dependency security` -workflow ajetaan
jokaisessa `main`-pull requestissa. `main`-pushissa se käynnistyy vain
dependency-polun package manifest-, lockfile-, Dependabot- tai dependency-/CI-
workflow-muutoksista. Workflow täydentää merge-CI:tä ajamalla production- ja
koko riippuvuuspuun auditin sekä rekisteriallekirjoitusten tarkistuksen. Se ei
päivitä riippuvuuksia automaattisesti, käytä `audit --fix` -komentoa tai
kirjoita repositoryyn. Päivittäinen cron on UTC-ajassa eikä seuraa
automaattisesti Europe/Helsinki-kesäaikaa.

Dependabotin avaama päivitys-PR käy läpi saman riskiperusteisen paikallisen ja
CI-testauksen kuin käsin tehty päivitys. Core säilyttää
`Test, typecheck and build`, `System security E2E`- ja `Web critical E2E`
-vastuut myös reusable-workflowin prefiksoiduissa jobeissa.
Electron-, native addon- ja Windows-paketointimuutoksissa ajetaan lisäksi
`Windows Electron critical E2E`, Windows package sekä packaged smoke sovitun
testimatriisin mukaan. Hyväksytyn käyttöönoton pakolliset tarkistukset ovat
`V2 acceptance` + `Audit dependencies`; koonti todentaa kaikki riskin
valitsemat jobit, vaiheet ja toistot. Dokumentoitu päätös ei korvaa nykyisten
GitHub-asetusten read-only-varmennusta ennen mergeä.

Dependabot version updates syntyy `.github/dependabot.yml`-tiedoston
viikkorytmistä eikä niitä mergeytetä automaattisesti. Security updates ei
käytä tavallisten versionpäivitysten cooldownia. Repositorion omistaja
varmistaa GitHubin `Settings` -> `Security` -> `Advanced Security` -näkymästä
Dependency graph-, Dependabot alerts- ja Dependabot security updates -tilat.
Ilman autentikoitua read-only-varmistusta niiden ei väitetä olevan käytössä.

Vihreä CI ei yksin todista liiketoimintasäännön tai turvallisuusmallin olevan
oikea. Katselmoinnissa tarkistetaan edelleen testien laatu, puuttuvat negatiiviset
tapaukset ja nykyisen local-MVP:n dokumentoidut turvallisuusrajat.

## Testidatan periaatteet

Testidata ei saa sisältää oikeita henkilötietoja, asiakastietoja, laskuja tai salaisuuksia.

Käytä selkeitä testinimiä.

Esimerkkejä:

- `Example Customer Oy`
- `Test Site 1`
- `Invoice Draft A`

## Milloin testi voidaan jättää tekemättä

Testi voidaan jättää tekemättä vain, jos muutos on dokumentaatiota, kommentti, pieni tyylimuutos tai muu selvästi ei-toiminnallinen muutos.

Jos testi jätetään pois toiminnallisesta muutoksesta, syy pitää kertoa.

## AI:n testausvastuu

Kun AI tekee muutoksen, sen pitää arvioida tarvitaanko testi.

Jos muutos koskee kriittistä logiikkaa, AI:n pitää ehdottaa testiä.

Jos testiä ei tehdä, AI:n pitää perustella miksi.

## Valmiin testauksen tarkistus

Ennen kuin muutos katsotaan valmiiksi, tarkista:

- testit kohdistuvat oikeaan asiaan
- testit ovat luettavia
- testit eivät nojaa tuotantodataan
- kriittinen virhepolku on huomioitu
- käyttöoikeudet on testattu backendissä
- domain-logiikka on testattu puhtaasti

## Observability- ja audit-testit

Kun muutos lisää eventin, lokin, auditin, retentionin tai tukipaketin:

- testaa vakaa eventName ja tuntemattomien kenttien torjunta
- testaa salaisuuksien, henkilötietojen, raw errorin ja kontrollimerkkien
  redaction tai torjunta
- testaa business auditin atominen rollback
- testaa, ettei operational writer -virhe muuta business-operaation tulosta
- testaa company- ja permission-raja sekä turvallinen read projection
- testaa rotaation, retentionin ja levybudejetin raja-arvot
- testaa, ettei lokinlukija seuraa symlinkkiä tai hyväksy ulkoista polkua
- testaa tukipaketin kielletty sisältö myös epäonnistuvissa poluissa
- testaa tapahtuman omistajuus ja business auditin transaction ownership
- testaa Activity-, Diagnostics-, tukipaketti- ja incident-index-projektion
  sisällytys tai poissulku
- testaa tuotannon compositionin observer/logger/failure sink -kytkentä;
  testiin erikseen injektoitu spy ei todista tuotantokytkentää
- käytä writerin hyväksymää tapahtumaa readerin ja strict clientin
  sopimustestissä; katalogierolle pitää olla nimetty poissulku tai testi
- todista edustava oikean käyttötapauksen virheketju: turvallinen syy ja
  vaihe -> kirjattu tapahtuma -> sallittu projektio -> UI/tukipaketti;
  yleinen käyttäjäviesti ei saa poistaa sisäistä turvallista syyluokitusta
- testaa eri lokivirtoihin lomittuneet aikaleimat sekä tapahtuma-, tavu- ja
  lähdebudjetit yhdessä: tiedostojärjestys ei todista tapahtumajärjestystä
- testaa puuttuva, viallinen, osittainen ja lukukelvoton lähde erikseen;
  lokituksen virheilmoitus ei saa vaatia epäonnistuvan writerin toimimista
- lisää riskin mukaan yksikkö-, integraatio- ja E2E-testi sekä onnistuvaan että
  rikkoutuvaan polkuun; yhden kerroksen testi ei yksin todista koko
  observability-ketjun failure behavioria

Lähdekoodin puutteen toistava tutkimustesti erotetaan korjauksen
regressiotestistä. Vihreä testi, joka odottaa nykyistä virhekäyttäytymistä,
todistaa puutteen, ei korjausta. Korjauksen hyväksyntätesti odottaa sovittua
oikeaa käyttäytymistä. Nykyiset vihreät testit eivät yksin todista uuden
tapahtumaperheen tai composition-kytkennän kattavuutta.

E2E:n pysyvä strategia on dokumentissa
`docs/architecture/e2e-testing-strategy.md`, skenaariot
`docs/architecture/r0-e2e-test-matrix.md`-tiedostossa ja runtime-rajat
`docs/architecture/e2e-test-environment.md`-tiedostossa.

`@playwright/test` on hyväksytty vain `apps/e2e`-pakettiin, täsmälleen sen
`package.json`-tiedostoon lukitulla versiolla. Tämä ei hyväksy muita
E2E-riippuvuuksia.

E2E ei korvaa yksikkö- tai integraatiotestiä. Invariantti testataan kattavasti
alimmalla sopivalla tasolla ja E2E todistaa edustavan koko järjestelmän polun.
Uusi moduuli tai merkittävä ominaisuus päivittää E2E-matriisiin onnistuvan,
permission-/tenant-eston ja failure-/recovery-polun sekä tarvittaessa
cross-module- ja packaged-turvarajan.

Uuden moduulin, platform-kyvykkyyden tai cross-module-sopimuksen testit
johdetaan myös `docs/architecture/module-integration-matrix.md`-dokumentista.
Testit varmistavat matriisiin kirjatut omistajuus-, permission-, audit-,
Diagnostics-, support bundle-, incident index-, backup- ja restore-rajat.
Matriisi ei korvaa moduulin omia invariansseja tai alempien tasojen testejä.

Kun olennainen työnkulku koostuu useasta peräkkäisestä tilasiirtymästä,
lisää sille nimetty ketjutesti korkeimmalla käytännöllisellä testitasolla.
Ketjutesti todistaa, että vierekkäiset siirtymät, niiden pysyvä tila ja
sivuvaikutukset toimivat yhdessä. Se ei korvaa yksittäisten siirtymien
domain-, application-, repository-, HTTP- tai turvallisuustestejä.

Manuaalinen `pnpm test:e2e:stress` antaa rajatun endurance-vertailutason. Sitä
ei ajeta joka pull requestissa eikä sen yksittäisestä muistilukemasta tehdä
suoraan absoluuttista tuotantorajaa. Skenaarion pitää silti epäonnistua
rikki menneestä työkuormasta, ulkoisesta verkkoyrityksestä, prosessiorvosta tai
puuttuvasta cleanupista. Vertailutason työkuorma ja tulkinta dokumentoidaan
`docs/architecture/e2e-endurance-baseline.md`-tiedostossa.

## Backup-, restore- ja päivitystestit

Backup/Restore testataan usealla tasolla:

- unit: container, manifesti, KDF-parametrirajat, polut, rotaatio ja tilakone
- integration: SQLite-snapshot, filesystem, `safeStorage`, staging ja rollback
- Electron E2E: native-dialogin capabilityt ja rendererin rajat
- hardened packaged Windows: oikea backup -> inspect -> restore -> restart
  synteettisellä profiililla

Installer/Update testataan:

- unit: manifesti, version/kanavan vertailu ja journalisiirtymät
- migration: source checksum, ketjun jatkuvuus, legacy-baseline, duplicate
  ordinal, release/build identity sekä SQL/history/metadata-mismatch ennen
  ensimmäistä pending schema -kirjoitusta
- integration: maintenance-lukko, shutdown, handoff ja first-start
- Windows package: clean install, upgrade, migration failure sekä business-
  ja binary-rollback

Windows MSI -release gate rakentaa jaeltavan prototyyppi-MSI:n vain kerran,
tarkastaa sen ja sitoo täsmälleen samat tavut Git-revisioon, release-
identiteettiin, tiedostonimeen, kokoon ja SHA-256-tiivisteeseen suljetulla
sidecar-manifestilla. Lifecycle-testit käyttävät tätä varmennettua MSI:tä.
Synteettiset upgrade- ja rollback-fixturet rakennetaan erikseen, minkä jälkeen
alkuperäisen release-MSI:n tavut varmennetaan uudelleen ilman rebuildiä.
Fixture ei saa muodostaa kovia linkkejä unpacked- tai installer-artifactin
tiedostoihin. Fixture käyttää itsenäisiä tiedostokopioita, jotta testin
rakentaminen ei muuta alkuperäisen artifactin linkkimäärää tai tee sen tiukasta
runtime-polkuvalidoinnista virheellistä.

Jaeltavan unpacked desktopin tai installer-payloadin paikallinen
release-candidate-portti käyttää samaa build-once-periaatetta. Puhtaasta
commitista rakennettu täsmällinen output:

- validoidaan manifestia, build-identiteettiä ja inventaariota vasten
- käynnistetään, suljetaan hallitusti ja käynnistetään uudelleen samalla
  synteettisellä profiililla
- tarkistetaan prosessi- ja loopback-orpojen varalta
- todistetaan update- tai first-start-rajaa muuttavassa työssä myös edellisen
  hyväksytyn pienemmän version identiteetin päälle
- säilytetään samoina tavuina manuaalista kokeilua ja seuraavaa artifact-
  porttia varten; portin jälkeen tehty rebuild on uusi todistamaton ehdokas.

Tavallinen puhtaan profiilin smoke ei yksin todista päivityskelpoisuutta. Sen
rinnalla tarvitaan edellisen hyväksytyn version tilasta käynnistyvä
release-candidate-smoke, jotta sama versio eri tavuilla, downgrade ja
first-start-identiteetin ristiriidat havaitaan ennen käyttäjän profiilia.

Backup-, restore-, installer- tai update-polun onnistumista ei todisteta vain
mockilla tai selain-E2E:llä. Windowsin tiedosto-, prosessi-, `safeStorage`- ja
paketointirajat vaativat packaged-testin.

Packaged-testin supervisor käyttää yhtä koko omistetun prosessipuun siivouksen
kattavaa deadlinea. Saman puun ympärille ei lisätä sisäkkäistä command-,
acceptance- tai scenario-watchdogia. Jos täsmällinen prosessipuun siivous
epäonnistuu, tulos pysyy virheenä. CI ei saa jäädä ulkoiseen aikakatkaisuun
ilman turvallista terminal-tulosta eikä child-kahvan vapautusta saa tulkita
onnistuneeksi siivoukseksi. Business-postconditionit tarkistetaan erillisessä
read-only-verifierissä vasta todistetun `processTreeAbsent`-tilan jälkeen.

Restorea muuttava packaged-testi käynnistää vähintään kaksi eri
Electron-prosessia samaa synteettistä palautettua profiilia vasten. Sen pitää
todistaa palautetun tietokannan identiteetti ennen backendin avausta,
auktoritatiiviset business-artifactit restartin jälkeen, uuden
runtime-sessionin kelvollisuus, vanhan session vaihtuminen, backupin jälkeisen
mutaation poistuminen ja konekohtaisen salaisuuden poissulku portable
backupista. Prosessien välinen testitila saa sisältää vain synteettisiä hasheja
ja tunnisteita.

Backup- ja restore-observability testataan lisäksi tapahtumasopimuksen,
projektion ja operaation eristämisen tasoilla:

- jokaisella epäonnistuvalla lifecycle-polulla on täsmälleen yksi nimetty
  päätetapahtuma
- loggerin tai observerin virhe ei muuta backupin, restoren tai rollbackin
  lopputulosta
- manuaalista palautusta vaativa tila tuottaa erillisen
  `restore.recoveryRequired`-tapahtuman
- Diagnostics, support bundle ja incident index noudattavat omia
  allowlist- ja minimointisääntöjään myös restartin yli
- profile protection -tapahtumia ei kirjoiteta business auditiin eikä näytetä
  Activityssa
- polut, profiili-, yritys- ja artifact-tunnisteet, journalit, manifestit,
  checksumit, salaisuudet ja raw errorit torjutaan tai minimoidaan lähteen
  vaatimusten mukaan

30 minuutin soak on pakollinen vain, kun muutos koskee runtimea, native
addonia, prosessien elinkaarta, pitkäkestoista tiedosto-operaatiota tai
release gatea. Tavallinen domain-, UI- tai docs-muutos ei vaadi soakia.
