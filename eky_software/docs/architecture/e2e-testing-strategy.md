# E2E-testausstrategia

Tämä dokumentti määrittelee Eky R0:n system-, selain-, Electron development-
ja packaged-smoke-testitasot. Pysyvä skenaarioluettelo on
[R0-testimatriisissa](r0-e2e-test-matrix.md) ja turvallinen runtime
[E2E-testiympäristössä](e2e-test-environment.md).
Käytännön testipohjat, ajokomennot ja vianhaun aloitus ovat
[testinkirjoittajan pikaohjeessa](../ai/e2e-test-authoring-guide.md).

## Testitasot

- Playwright system API: HTTP-, session-, persistence-, fault- ja
  recovery-rajat ilman selain-UI:ta.
- Playwright web: laajat selainpohjaiset käyttäjäpolut.
- Playwright Electron development: rajatut main/preload/renderer-
  integraatiopolut.
- Hardened packaged `Eky.exe`: packaged smoke-, recovery- ja capability-testit.
- Manuaalinen endurance-baseline: rajattu pitkäkestoisempi system- ja
  web-työkuorma sekä erillinen Electron stress- ja soak-työkuorma ilman
  tuotantodataa tai ulkoista verkkoa.

Packaged Electron fuseja tai window security -asetuksia ei heikennetä
Playwrightin vuoksi. Jos hardened-artifactia ei voida ohjata turvallisesti,
testi tehdään development-profiililla ja production-artifactille erillisellä
smoke/recovery-polulla.

## Eristys

Jokainen E2E-testi saa omat:

- SQLite-tietokannan
- PDF-varaston
- operational/security-lokihakemiston
- temp- ja support bundle -hakemiston
- synteettisen testidatan

Web-worker jakaa vain Chromium-selainprosessin: jokaisella testillä on oma
context, page, session ja backend/Vite-palvelut. Selaimen worker-juuri ja
testin datajuuri siivotaan omilla varmennetuilla elinkaarillaan
[nykyisen omistajuussopimuksen](e2e-test-environment.md#chromiumin-worker--ja-testikohtainen-eristys)
mukaan. Testin tiedot eivät siirry seuraavaan testiin.

E2E ei käytä oikeaa SMTP:tä, ulkoista verkkoa, oikeita salaisuuksia,
asiakastietoja tai laskuja.

## Matriisin sisältö

Jokaiselle moduulille dokumentoidaan:

- tavalliset käyttäjäpolut
- validointi- ja permission-estot
- väärä yrityskonteksti
- idempotenssi ja toistuvat komennot
- selainrefresh ja desktop restart
- tietokanta-, levy-, PDF-, SMTP- ja lokikirjoitusvirheet
- mahdottomat UI-tilat suoran API-kutsun kautta
- recovery keskeneräisen transaktion, katkenneen JSONL-rivin ja väliaikaisen
  tiedoston jälkeen
- varmistus, ettei virhevastauksessa, lokissa tai tukipaketissa ole salaisuutta
  tai tarpeetonta henkilötietoa

## Nykyinen selain- ja recovery-kattavuus

Nykyinen Playwright-kokonaisuus todistaa eristetyssä runtimessa:

- Customers- ja Company Settings -käyttäjäpolut, refreshin sekä turvallisen
  Activity- ja Diagnostics-projektion
- laskuluonnoksen elinkaaren, snapshotin, käännetyn ALV:n, peruutuksen,
  osahyvityksen, refreshin ja kaksoiskomentojen sivuvaikutusrajat
- fake SMTP-, PDF-storage-, tietokantatransaktio- ja operational writer
  -virheet
- backend-restartin, runtime-sessionin kierron, SQLite-lockista toipumisen,
  katkenneen JSONL-rivin sekä prosessin ja loopback-portin vapautumisen
- hostile markup -tekstin turvallisen DOM- ja PDF-käsittelyn ilman ulkoista
  verkkoliikennettä.

Electron development -E2E kattaa nyt preload-rajan, navigoinnin,
permission-pyynnöt, yhden instanssin, PDF-esikatselun, safeStorage-salaisuuden,
tukipaketin, lokikansion, lasku-PDF:n paikallisen arkistokopion
failure/recovery/conflict-polut, restartin sekä backendin odottamattoman ja
käynnistysvaiheen virheen. Arkistointiskenaariot todistavat, että onnistunut
toimitus säilyy arkistovirheessä, pending-task palautuu restartin jälkeen ja
eri sisältöistä olemassa olevaa tiedostoa ei korvata tai yritetä
automaattisesti uudelleen.

Packaged smoke säilyy erillisenä hardened-artifactin porttina. Salattu
backup/restore-, recovery point-, activation journal- ja rollback-polku on
toteutettu ja todennettu kaksiprosessisella Windows packaged -testillä.
Installer/update-polut käyttävät erillistä
[Windows-hyväksyntäharnessia](windows-installer-acceptance-harness-v2.md),
eivät näiden kolmen Playwright-fixturen läpäisyä korvaavana todisteena.
Pilvi-identiteetin tenant-matriisi on myöhempi erillinen checkpoint. Ensimmäinen
30 minuutin Electron-soak on dokumentoitu
`e2e-desktop-endurance-baseline.md`-tiedostossa ja backup/restore-kohtainen
release-todiste `local-backup-and-restore-plan.md`-tiedostossa.

## Observabilityn E2E

Nykyinen system- ja web-E2E kattaa:

- business-muutoksen ja activity feed -eventin vastaavuuden
- permission-rajatun diagnostics-näkymän
- rikkinäisen lokirivin ohittamisen ja tukidatan rehellisen truncation-tilan
- lokikirjoitusvirheen siten, ettei alkuperäinen business-tulos tai pakollinen
  audit muutu
- fake provider -virheiden turvalliset Diagnostics- ja support-projektiot.

Lokien kuukausiraja ja retention testataan alemmilla tasoilla.
Lokikansion avaaminen ja varsinaisen `.json.gz`-tukipaketin luonti sekä
checksumit säilyvät desktopin integraatio- ja packaged-smoke-vastuina.

## CI ja endurance

V2:n CI-kytkentä valitsee pull requestin portit nykyisen riskisuunnitelman
mukaan. Main-, ajastettu ja manuaalinen kokonaisajo suorittavat kaikki portit.
E2E-perheet ovat:

- eristetyn system security E2E -joukon
- Chromiumin kriittiset web-käyttäjäpolut yhdellä workerilla
- kriittiset Electron development -käyttäjäpolut yhdellä workerilla työssä
  `Windows Electron critical E2E`
- yhden Windows pilot -paketoinnin, tavallisen smoken ja viisi pakettitapausta
  työssä `Windows packaged smoke and recovery`. Smoke, sarjan valmistelu,
  supervisor-build ja sarja pysyvät samassa työssä alkuperäisen manifestipinin
  ja loppuvarmennuksen kanssa; sarja ei rakenna pakettia uudelleen.

Tavalliset Playwright-jobit käyttävät yhtä CI-retryä lisätodisteen keräämiseen ja
`failOnFlakyTests`-asetusta, joten retryllä vasta läpäisevä testi epäonnistaa
jobin. Se kuluttaa [yhteisen uusintakäytännön](../ai/testing-rules.md#enintään-yksi-uusinta)
yhden uusinnan. Trace ei korvaa [testityypin omaa virhetodistetta](../ai/e2e-test-authoring-guide.md#kun-testi-epäonnistuu).
Raskaita E2E-jobeja ei ajeta erikseen jokaisessa `antsa`-pushissa.
Pakettisarjan nykyinen nollan retryn asetus säilyy.

Nykyisessä V2-kytkennässä `ci-cadence-contracts.yml` omistaa laukaisun ja
vakaan `V2 acceptance` -koonnin. `ci.yml` on sen reusable core, ei toinen
suoraan PR:stä käynnistyvä testiketju. Sen erillinen `electron_diagnostic`
-käsikäynnistys valitsee molemmat Windows-E2E-työt sekä development-työn
erillisen käynnistyshavainnon kytkentätestin; se ei tuota kokonaiskoontia tai korvaa
normaalia hyväksyntää. Koonti vaatii kaikki valitut perheet,
toistot ja pakolliset vaiheet; odottamaton skip, puuttuva tulos tai peruutus
ei kelpaa onnistumiseksi. Riippuvuusturva säilyy erillisenä työnkulkuna.
Riskisuunnitelman `electronCritical` ja `packageSmoke` valitsevat eri työt,
joiden kokonaisrajat ovat 45 ja 35 minuuttia. GitHubin kriittisen Electron-
sarjan oma Playwright-raja on 35 minuuttia. Paikallinen sarja käyttää edelleen
30 minuuttia. Testien ja siivouksen omat rajat säilyvät. Kokonaisajon
hyväksyntä vaatii uuden revision näytön.

CI-kytkennän ja required-check-sopimuksen omistava ohje on
[Windows-hyväksyntäharness](windows-installer-acceptance-harness-v2.md).
Repositorion todellinen ruleset varmistetaan GitHubista ennen asetusten
muutosta; paikallinen dokumentaatio ei muuta GitHub-asetuksia.
Checkien nimiä ei muuteta hiljaisesti, koska branch protection viittaa
GitHubissa täsmällisiin check-nimiin.

Linuxin desktop-testit ovat ensimmäisessä ja muiden pakettien testit sekä
tyypitys-/build-/tarkistusprosessivaiheet toisessa pakollisessa työssä.
Työt ovat peräkkäisiä, kumpikin 15 minuuttia, yhteisvara 30 minuuttia.
Molemmat vaaditaan koontiin; tarkka valmistelu-, sisältö- ja
virheaineistosopimus on [core-testauksen ohjeessa](../ai/testing-rules.md#core-cin-pakettisarjojen-ajo).

`pnpm test:e2e:stress` on manuaalinen, eikä kuulu jokaiseen pull requestiin.
System/web-työkuorma ja ensimmäiset vertailuarvot on dokumentoitu tiedostossa
`e2e-endurance-baseline.md`. Electronin rajattu stress-baseline ajetaan
komennolla `pnpm test:e2e:desktop-stress` ja 30 minuutin manuaalinen soak
komennolla `pnpm test:e2e:desktop-soak`. Desktop-mittarit ja tulkintasäännöt
ovat tiedostossa `e2e-desktop-endurance-baseline.md`.

Backup/restore-release gate käyttää lisäksi hardened Windows packaged smokea
kahdessa peräkkäisessä Electron-prosessissa. Ensimmäinen prosessi tekee
synteettisestä profiilista salatun backupin ja aktivoi palautuksen. Toinen
prosessi todistaa ennen backendin avausta palautetun SQLite-tiedoston tarkan
hashin ja startupin jälkeen auktoritatiiviset PDF:t, kadonneen
backupin jälkeisen mutaation, uuden runtime-sessionin sekä backupista
poissuljetun konekohtaisen salaisuuden jatkuvuuden. Smoke ei käytä oikeaa
asiakasdataa, oikeaa salasanaa tai ulkoista verkkoa.

## Nykyisten moduulien jäädytetty E2E-perusta

Historiallinen commit `a58718aea394f6007adbe697928523a793bb343f` jäädytti Customers-,
Company Settings-, Invoicing-, Activity-, Diagnostics- ja Desktop-runtime-
kokonaisuuksien nykyisen E2E-perustan. GitHub CI run 287:n ensimmäinen ajo ja
erillisellä puhtaalla Windows-runnerilla tehty toinen Windows Electron
critical E2E -ajo olivat vihreitä. Tämän jälkeen myös paikallinen 30 minuutin
desktop-soak valmistui vihreänä.

Jäädytys tarkoittaa, että:

- olemassa olevia matriisiskenaarioita tai niiden turvarajoja ei poisteta,
  ohiteta tai heikennetä vain uuden ominaisuuden toteutuksen helpottamiseksi
- timeout-, retry-, sandbox-, session-, tenant- ja permission-sääntöjä ei
  löysennetä ilman erillistä dokumentoitua päätöstä
- uusi ominaisuus laajentaa matriisia omilla onnistumis-, esto- ja
  failure/recovery-polkuillaan
- testin toteutus voidaan refaktoroida, kun skenaarion sopimus ja havaittava
  käyttäytyminen säilyvät
- löydetty regressio korjataan tuotantokoodissa tai kirjataan rehellisesti
  findingiksi; testiä ei muuteta peittämään regressiota.

Customer Overview on sittemmin toteutettu; sen nykyinen kattavuus on
[testimatriisissa](r0-e2e-test-matrix.md#customers). Uudet ominaisuudet eivät
avaa nykyisten moduulien valmiita turvarajoja uudelleen ilman todettua syytä.

## Riippuvuuspäätös

Projektin omistaja on hyväksynyt `@playwright/test`-paketin vain `apps/e2e`-
testipakettiin täsmälleen sen `package.json`-tiedostoon lukitulla versiolla
sekä vastaavan Chromium-testibinäärin. Selainbinääri ei kuulu
Eky.exe-artifactiin.

Hyväksyntä ei kata erillistä `playwright`- tai `playwright-core`-lisäystä eikä
mitään muuta testikirjastoa. Jos Electron-rajapinta ei ole käytettävissä
hyväksytyn paketin kautta, työ pysäytetään ennen uuden riippuvuuden lisäämistä.

## Definition of Done

Uusi moduuli tai merkittävä ominaisuus lisää matriisiin vähintään onnistuvan
polun, permission-/tenant-eston ja failure-/recovery-polun. Cross-module-polku
ja packaged-turvaraja lisätään silloin, kun muutos niitä koskee.

Invariantit, laskenta, validointi, atomisuus ja laajat rajataulukot testataan
edelleen alimmalla sopivalla tasolla. E2E-tapaukset valitaan
luottamusrajoista, tilakoneista, sivuvaikutuksista ja todellisista
rikkoutumistavoista; niitä ei kasvateta satunnaisilla variaatioilla.
