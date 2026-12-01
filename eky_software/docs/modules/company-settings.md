# Company Settings -moduuli

Tämä dokumentti kuvaa ohjelmaa käyttävän yrityksen omien tietojen ja oletusasetusten moduulin.

Käyttäjälle näkyvä nimi voi olla esimerkiksi **Oma yritys**.

## Tarkoitus

Company Settings -moduuli sisältää ohjelmaa käyttävän yrityksen perustiedot ja oletusasetukset.

Se ei ole asiakas.

Se kuvaa yritystä, joka käyttää Ekyä ja joka myöhemmin muodostaa esimerkiksi laskun lähettäjän tiedot.

Ensimmäisessä vaiheessa moduulin tärkein tavoite on erottaa:

- ohjelmaa käyttävän yrityksen omat tiedot
- asiakkaiden tiedot
- laskutuksen myöhemmät snapshot-tiedot

## Moduuli Omistaa

Company Settings omistaa:

- oman yrityksen perustiedot
- oman yrityksen Y-tunnuksen
- oman yrityksen ALV-tunnuksen
- oman yrityksen yhteystiedot
- oman yrityksen kotisivutiedon
- oman yrityksen pääosoitteen
- oman yrityksen pankkitietojen master datan
- oletustuntihinnan
- tuntityön pikavalinnan
- oman yrityksen yleiset oletukset, jotka eivät kuulu toisen moduulin liiketoimintasäännöiksi

Laajempi käyttäjälle näkyvä Asetukset-osio voi sisältää usean moduulin näkymiä.

Invoicing omistaa omat liiketoimintakriittiset asetuksensa, kuten ALV-kannat,
maksuehdot, viivästyskoron, huomautusajan, numerointisarjat ja tilikauden.
Niitä ei siirretä Company Settingsin omistukseen vain siksi, että käyttöliittymä
näyttää asetukset samassa kokonaisuudessa.

## Moduuli Ei Omista

Company Settings ei omista:

- asiakkaita
- asiakaskohtaisia tuntihintaohituksia
- kohteita
- työmääräyksiä
- tuntikirjauksia
- materiaalikirjauksia
- laskuja
- laskurivejä
- laskulla käytettyjen tietojen snapshotteja
- maksutapahtumia

Customers-moduuli omistaa asiakaskohtaiset poikkeukset, kuten `hourlyRateOverrideCents`.

Invoicing-moduuli omistaa laskut, laskurivit ja laskulla käytetyt snapshot-arvot.

Käyttäjälle näkyvä Oma yritys -näkymä voi silti näyttää Invoicing-moduulin
omistamia laskutusasetuksia, kuten laskunumeroinnin, oletusviivästyskoron ja
huomautusajan. Tämä on UI-sijainti, ei moduuliomistajuuden muutos.

## MVP-Kentät

Ensimmäinen Company Settings MVP voi sisältää:

- `id`
- `companyId`
- `companyName`
- `businessId`
- `vatNumber`
- `streetAddress`
- `postalCode`
- `city`
- `email`
- `phone`
- `website`
- `emailDeliveryProvider`
- `emailSenderName`
- `emailSenderAddress`
- `emailSmtpHost`
- `emailSmtpPort`
- `emailSmtpSecurity`
- `emailUsername`
- `emailTestRecipientOverride`
- `emailSecretConfigured`
- `iban`
- `bic`
- `bankName`
- `defaultHourlyRateCents`
- `hourlyRateShortcut`
- `createdAt`
- `updatedAt`

Kenttien merkitys:

- `id` on asetusrivin tekninen tunniste.
- `companyId` rajaa tiedot nykyiseen yritykseen.
- `companyName` on oman yrityksen nimi.
- `businessId` on oman yrityksen Y-tunnus.
- `vatNumber` on oman yrityksen ALV-tunnus.
- `streetAddress`, `postalCode` ja `city` kuvaavat oman yrityksen pääosoitetta.
- `email`, `phone` ja `website` ovat oman yrityksen ensisijaiset yhteystiedot.
- `emailDeliveryProvider`, `emailSenderName`, `emailSenderAddress`,
  `emailUsername` ja `emailTestRecipientOverride` ovat sähköpostilähetyksen
  käyttäjän hallittavia ei-salaisia asetuksia.
- `emailSmtpHost`, `emailSmtpPort` ja `emailSmtpSecurity` ovat nykyisessä
  local-MVP:ssä vain kiinteän DNA-yhteysprofiilin yhteensopivuuslukutietoja.
  Niitä ei hyväksytä päivityspyynnöstä eikä näytetä muokattavina UI-kenttinä.
- `emailSecretConfigured` on käyttäjälle näytettävä tieto siitä, onko
  sähköpostisalaisuus asetettu myöhemmässä secrets-hallinnassa. Itse salaisuus
  ei kuulu Company Settings -tauluun eikä sitä palauteta frontendille.
- `iban`, `bic` ja `bankName` kuvaavat oman yrityksen maksutilin master dataa.
- `defaultHourlyRateCents` on oman yrityksen oletustuntihinta sentteinä.
- `hourlyRateShortcut` on käyttäjän määrittämä laskurivin nimike, joka voi
  ehdottaa tuntihinnan laskutus-UI:ssa.

## Oletustuntihinta

`defaultHourlyRateCents` on oman yrityksen oletustuntihinta sentteinä.

Ensimmäisessä toteutuksessa tuntihinta tallennetaan kokonaislukuna sentteinä, ei liukulukuna euroina.

Esimerkki:

```text
65,00 €/h -> 6500
```

Sitä käytetään myöhemmin, jos asiakkaalla ei ole asiakaskohtaista tuntihintaa.

Hinnoittelun perussääntö:

```text
jos customer.hourlyRateOverrideCents on asetettu
  -> käytä customer.hourlyRateOverrideCents
muuten
  -> käytä companySettings.defaultHourlyRateCents
```

Oletustuntihintaa voidaan käyttää myöhemmin esimerkiksi:

- työmääräyksissä
- työkirjauksissa
- laskutusluonnoksissa
- laskurivien muodostuksessa

Lopullinen hinnan käyttö päätetään kuitenkin laskutus-, työmääräys- ja työkirjausmoduulien yhteydessä.

## Tuntityön Pikavalinta

`hourlyRateShortcut` on valinnainen, enintään 50 merkin mittainen yhden rivin
teksti, esimerkiksi `työ` tai `laskutus`.

Kun käyttäjä kirjoittaa uuden laskurivin nimikkeeksi täsmälleen tämän arvon,
laskutus-UI saa ehdottaa riville tuntiyksikköä ja voimassa olevaa tuntihintaa.
Vertailu tehdään trimmattuna ja kirjainkoosta riippumatta.
Asiakas pitää valita ennen pikavalinnan kirjoittamista, jotta mahdollinen
asiakaskohtainen tuntihinta voidaan huomioida oikein.

Hintalähde ratkaistaan seuraavassa järjestyksessä:

```text
customer.hourlyRateOverrideCents
  ?? companySettings.defaultHourlyRateCents
```

Automaattitäyttö tapahtuu yhdelle lomakeriville enintään kerran. Jos käyttäjä
on syöttänyt tai muuttanut yksikköhintaa käsin, pikavalinta ei saa ylikirjoittaa
sitä. Tallennetusta luonnoksesta avattua hintaa ei myöskään täytetä uudelleen.

Pikavalinta on käyttökokemuksen oletus, ei laskennan domain-sääntö. Invoicing
tallentaa laskuriville käyttäjän hyväksymän eksplisiittisen yksikköhinnan, ja
backend validoi sekä laskee rivin normaalisti. Tyhjä `hourlyRateShortcut`
poistaa toiminnon käytöstä.

## Sähköpostiasetusten Ei-Salainen Runko

Oma yritys -näkymä voi näyttää ja tallentaa sähköpostilähetyksen ei-salaiset
asetukset:

- `emailDeliveryProvider`: `dryRun` tai `dnaSmtp`
- `emailSenderName`
- `emailSenderAddress`
- `emailUsername`
- `emailTestRecipientOverride`

`dnaSmtp` käyttää aina backendin omistamaa profiilia
`smtp.dnamail.fi:465` + implicit TLS, vähintään TLS 1.2. Hostia, porttia tai
security-mallia ei voi muuttaa Company Settingsistä. Lähettäjän osoitteen ja
DNA SMTP username -arvon pitää olla sama osoite. Nykyinen hallittu SMTP-testi
lähettää vain asetusten testivastaanottajalle eikä muuta laskua lähetetyksi.
Täysin paikallinen dry-run ei muodosta verkkoyhteyttä.

SMTP-salasanaa, OAuth-tokenia tai muuta salaisuutta ei tallenneta Company
Settings -tauluun, API-vastaukseen, frontendin pysyvään tilaan eikä
Git-repositorioon. Local desktop -salaisuuden lifecycle on toteutettu erillisen
`docs/architecture/email-delivery-and-secrets-plan.md` -linjan mukaisesti.

`emailSecretConfigured` on lukutieto. Se saa kertoa käyttäjälle, onko salaisuus
asetettu secret store -mallin kautta,
mutta se ei sisällä salaista arvoa eikä sitä käytetä salaisuuden
tallentamiseen.

Salaisuuspaneeli mountataan vain app-kerroksen vahvistamassa Electron-
runtimessa. Tavallinen selainkehitys ei kutsu sähköpostisalaisuuden tila-,
asetus- tai poistoreittejä.

Company Settingsin application-kerroksessa on toteutettu rajatut salaisuuden
asettamisen, poistamisen ja tilan tarkistamisen käyttötapaukset. Ne:

- saavat `companyId`-arvon vain validoidusta `ActorContext`-oliosta
- vaativat eksplisiittisen `manageCompanyEmailSecret`-permissionin
- käyttävät `CompanyEmailSecretStore`-porttia
- kirjoittavat asetus- ja poistotapahtumista rajatun audit eventin, jossa ei ole
  salaista arvoa tai siitä johdettua tietoa
- palauttavat vain `configured: true | false` -tilan
- eivät voi lukea tai palauttaa salaista arvoa

Koko Oma yritys -master-datan päivitys vaatii erillisen
`manageCompanySettings`-permissionin. Sähköpostisalaisuuden hallintaan
tarkoitettu `manageCompanyEmailSecret` ei anna oikeutta muuttaa yrityksen
nimeä, osoitetta, pankkitietoja tai muita Company Settings -kenttiä.

Secret lifecycle -audit käyttää yhtä operaatiokohtaista riviä. Ensin
tallennetaan `pending`, jonka jälkeen sama rivi päivitetään varmistetun
onnistumisen perusteella `succeeded`-tilaan tai vain todistetun
vaikutuksettoman virheen perusteella `failed`-tilaan. Epäselvä vaikutus tai
auditin loppupäivityksen virhe säilyttää `pending`-rivin; tilaluku tai restart
ei ratkaise sitä automaattisesti. Auditissa
ei ole salaista arvoa, hashia, pituutta, `secretRef`-arvoa tai muuta
salaisuudesta johdettua tietoa.

Käyttötapaukset on kytketty desktop-sessionilla suojattuihin tila-, asetus- ja
poisto-HTTP-reitteihin, API-clientiin ja Oma yritys -näkymän erilliseen
salasanapaneeliin. Tavallinen selainkehityksen backend ei rekisteröi näitä
reittejä. Salasanakenttää ei esitäytetä, arvoa ei pidetä React-tilassa ja kenttä
tyhjennetään onnistuneen tallennuksen jälkeen. Company Settings saa käyttää
vain lifecycle-storea ja konfigurointitilaa. Erillinen
`CompanyEmailSecretReader` on backend-only ja
varattu myöhemmälle hyväksytylle SMTP-providerille; sitä ei saa antaa HTTP:lle,
API-clientille, preloadille, rendererille tai web-UI:lle.

Backendin composition kytkee tämän readerin samaan salaisuusoperaatioiden
pääsy- ja sulkutilaan ennen sen luovuttamista SMTP-providerin compositionille.
Tämä ei anna asetusten käyttötapauksille oikeutta lukea salaisuutta eikä
siirrä SMTP-toimituksen omistajuutta. Tarkka lopputulos- ja sulkuraja on
[D2-sopimuksessa](../architecture/email-delivery-and-secrets-plan.md#d2n-sulku-ja-epävarma-tulos).

## Asiakaskohtainen Tuntihinta

Asiakaskohtainen tuntihinta ei kuulu Company Settings -moduulin omistamaan dataan.

Customers-moduuli omistaa kentän:

```ts
hourlyRateOverrideCents: number | null
```

Säännöt:

- jos `hourlyRateOverrideCents` on `null`, käytetään `companySettings.defaultHourlyRateCents`-arvoa
- jos `hourlyRateOverrideCents` on annettu, se ohittaa oletustuntihinnan kyseiselle asiakkaalle
- `0` ei tarkoita "ei asetettu"
- `0` tarkoittaa nolla senttiä eli nolla euroa
- puuttuva arvo kuvataan siksi `null`-arvolla

## Snapshot-Periaate

Oletustuntihinta ja asiakaskohtainen tuntihinta voivat muuttua ajan myötä.

Siksi laskulle tai laskuriville tallennetaan myöhemmin käytetty tuntihinta snapshotiksi.

Vanha lasku ei saa muuttua, vaikka:

- `companySettings.defaultHourlyRateCents` muuttuu
- `customer.hourlyRateOverrideCents` muuttuu
- asiakkaan muut tiedot muuttuvat

Invoicing-moduuli omistaa laskulla käytetyn tuntihinnan snapshotin.

Oman yrityksen pankkitiedot ovat Company Settings -master dataa. Hyväksytylle
laskulle tallennetaan myöhemmin maksutietojen snapshot, jotta vanhat laskut
eivät muutu, vaikka Oma yritys -kohdan IBAN, BIC tai pankin nimi muuttuu.
PDF, print-layout ja sähköpostilähetys käyttävät hyväksytyn laskun
snapshot-tietoja, eivät suoraan muuttuvaa Company Settings -dataa.

Oman yrityksen yhteystiedot, kuten sähköposti, puhelin ja kotisivu, kuuluvat
Company Settings -master dataan. Hyväksytty lasku snapshottaa laskulla
käytettävät yhteystiedot. Jos kotisivua ei ole annettu, sitä ei näytetä
laskulla tai PDF:n footerissa.

Oman yrityksen ALV-tunnus kuuluu samaan master-data-ajatteluun. Kun `vatNumber`
lisätään Company Settingsiin, hyväksytty lasku snapshottaa sen arvon
`seller_vat_number`-kenttään eikä hae sitä myöhemmin muuttuvista asetuksista.

## Moduulirajat

Company Settings omistaa:

- oman yrityksen tiedot
- oman yrityksen ALV-tunnuksen
- oman yrityksen yhteystiedot ja kotisivun
- oletustuntihinnan
- oman yrityksen yleiset oletukset
- tuntityön pikavalinnan
- oman yrityksen pankkitietojen master datan

Customers omistaa:

- asiakaskohtaisen tuntihintaohituksen
- asiakas-master-datan

Invoicing omistaa:

- laskut
- laskurivit
- ALV-kannat
- maksuehdot
- viivästyskoron ja huomautusajan laskutusasetukset
- numerointisarjat
- tilikauden
- laskulla käytetyn tuntihinnan snapshotin
- laskulla käytetyt lähettäjä- ja asiakastiedot snapshotteina, jos ne päätetään tallentaa laskulle
- hyväksytylle laskulle tallennettavan maksutietojen snapshotin

Työhön liittyvät vastuut jakautuvat [moduulirajojen](../architecture/module-boundaries.md) mukaan:

- Work Orders omistaa työmääräykset ja työn suunnittelun.
- Work Entries omistaa itsenäiset operatiiviset työaikakirjaukset.
- Material Entries omistaa itsenäiset materiaalitapahtumat.
- [Work Reports](work-reports.md) omistaa työraporttiasiakirjan, dokumenttirivit ja toimistokäsittelyn.

Mahdolliset työkohtaiset hintapäätökset ja niiden omistajuus sovitaan
erikseen, jos tällainen sääntö myöhemmin päätetään.

Toinen moduuli ei saa muuttaa Company Settings -dataa suoraan.

## Perustietojen tallennusvastauksen sopimus

Oma yritys -perustietojen PUT tarkistaa permissionin ja koko syötteen ennen
secret storen tilalukua. Vastaukseen tarvittava `emailSecretConfigured`
luetaan ennen master-datan ja pakollisen auditin atomista kirjoitusta.
Pending- tai epäonnistunut tilaluku ei saa muuttaa kumpaakaan. Onnistunut
kirjoitus palauttaa jo luetun boolean-tilan ilman uutta, commitin jälkeistä
secret store -kutsua. Tilaluvun virhettä ei muuteta arvoksi `false`.
GET ja erilliset salaisuuden lifecycle-operaatiot säilyvät erillisinä.
Tämä ei takaa vastauksen toimitusta verkkokatkossa eikä poista mahdollista
salaisuuden tilan muuttumista erillisen samanaikaisen operaation vuoksi.

Web-feature sallii vain yhden perustietojen tallennuksen kerrallaan.
Kenttiä voi muokata odotusaikana: vastaus saa normalisoida lomakkeen ja näyttää
tallennusonnistumisen vain, jos saman muokkaussession syöte ei ole muuttunut.
Uudempi syöte säilyy tallentamattomana seuraavaa käyttäjän tallennusta varten.
Poistuneen näkymän tai vaihtuneen API-clientin vastaus ei muuta uuden session
lomaketta, palautetta tai tallennuksen varattu-tilaa. Virhe säilyttää syötteen
ja vapauttaa saman session käsintallennuksen; automaattista uusintaa ei tehdä.

Master-datan audit ja sen turvallinen Activity-projektio säilyvät. Pelkkä
vanhan UI-vastauksen sivuuttaminen ei ole uusi business- tai diagnostics-event.
Tilaluvun tekninen virhe kulkee nykyisen turvallisen HTTP-/operational-ketjun
kautta ilman raakavirhettä, asetusten arvoja tai salaisuutta. Rajattu korjaus
ei muuta tietomallia, backup-sisältöä tai tietokanta-adapterin transaktiota.
CS-1/CS-2 on hyväksytty PR #293:n ja mainin porteissa; tämä otsikko omistaa
nykyisen sopimuksen. [M1:n historiallinen checkpoint](../architecture/release-0.3.0-m1-preparation-plan.md#oma-yritys-rajattu-tallennuskorjaus)
säilyttää hyväksyntänäytön;
[testimatriisi](../architecture/r0-e2e-test-matrix.md#company-settings) kattavuuden.

<a id="d-valmistelun-avoin-päätös"></a>

## D-paketin hyväksytyt toteutusrajat

CS-1/CS-2:n alkuperäinen hyväksyntä ei yksin sulkenut D-pakettia.
D1-D3 ja niitä täydentävä HTTP-sulkukorjaus on sittemmin hyväksytty
[PR #309:n loppuhyväksynnässä](https://github.com/eky-software/eky/pull/309#issuecomment-6324156808)
main-revisiolla `286cc3227ffe37dd44417750636ec30d460a61e1`.
[D:n omistava suunnitelma](../architecture/release-0.3.0-company-settings-plan.md)
ja M1 erottavat tämän hyväksynnän myöhemmän revision omista porteista;
vanhat ensivirheet eivät muutu korjatuiksi. Omistaja hyväksyi 17.10.2026
seuraavat edelleen säilyvät rajat:

- D1 vaatii saman muokkaussession onnistuneen, validoidun alkuluvun ennen
  perustietolomakkeen muokkausta ja tallennusta. Virheessä tarjotaan käsin
  tehtävä uusi luku; onnistunut tyhjä vastaus säilyy normaalina ensikäyttönä.
- D-P1 säilyttää vaikutuksiltaan epäselvän salaisuusoperaation pendinginä
  ja estää uudet sekä aloittamattomat broker-operaatiot epävarmassa
  runtime-sukupolvessa. Hallittu uudelleenkäynnistys edellyttää vanhan
  omistajan työn päättymisen todistusta ja nykytilan validointia. Vanhakin
  salaisuus voi palautua; uusi käyttäjän vahvistama lähetys saa käyttää
  validoitua nykytilaa. Vanha pending ei silti muutu ratkaistuksi.
- D-P2/A säilyttää salaisuuspalvelun tilahäiriössä GETin ja PUTin eston.
  CS-1:n precommit-tilaluku ja CS-2:n muokkausten suoja säilyvät.

Ei automaattista restartia, tallennuksen uusintaa tai myöhäisen auditin
taustasovitusta. Jo alkanutta SMTP-toimitusta ei väitetä perutuksi.
Nykytilan tilaluku ei yksin todista aiemman operaation lopputulosta.

D1:n esto koskee vain perustietolomaketta. Erilliset backup-, diagnostiikka-
ja muiden asetusten paneelit säilyvät käytettävissä. Vanhan session tai
latausyrityksen vastaus ei avaa nykyistä lomaketta, muuta sen arvoja tai
näytä vanhaa virhettä. Vain käyttäjän nimenomainen tallennus tekee PUTin.
Vanhan vastauksen sivuuttaminen ja latausvalmius eivät tuota uutta audit-
tai diagnostiikkatapahtumaa; nykyiset kirjoitusten audit ja turvalliset
API-virheet säilyvät. Synteettisen selainvastauksen hylkäys ei todista
aidon backend-virheen operational-kirjausta.

[D:n toteutussuunnitelma](../architecture/release-0.3.0-company-settings-plan.md)
nimeää nykyiset kutsujat, rajatut työpalat, hyväksytyt päätökset ja testit.
Nykyiset käyttöoikeudet ja yritysrajaus säilyvät. Suunnitelman vaihtoehdot
B/C tai laajempi pysyvä kuittausjärjestelmä eivät kuulu hyväksyttyyn toteutukseen.

## UI-Ajatus

Nykyinen sivupalkin kohta:

```text
Oma yritys
```

Ensimmäinen näkymä voi sisältää:

- oman yrityksen perustiedot
- oman yrityksen yhteystiedot
- oman yrityksen ALV-tunnuksen
- oman yrityksen osoitteen
- oman yrityksen pankkitiedot
- oletustuntihinnan
- tuntityön pikavalinnan

Oma yritys -näkymä kokoaa local-MVP:ssä myös ensimmäisiä laskutusasetuksia.
Tämä on käyttöliittymän koonti eikä moduulien yhdistäminen: laskutusasetusten
domain-, API- ja persistence-vastuu säilyy Invoicing-moduulilla.

Laskutusasetuksissa voidaan näyttää esimerkiksi:

- laskunumerointi
- numerointisarjat
- tilikausi
- maksuehdot
- ALV-kannat

Näiden UI-sijainti voi olla käyttäjän kannalta Oma yritys / Asetukset -kokonaisuudessa, mutta niiden domain-omistaja on Invoicing. Oma yritys -näkymä ei saa muodostaa laskunumeroita tai omistaa numerointisarjojen sääntöjä, vaikka se näyttäisi niiden lomakkeen käyttäjälle. Kun laskunumerointia on jo käytetty, Oma yritys -näkymän normaali numerointilomake lukitaan ja käyttäjälle näytetään varoitus, jotta laskunumerohistoriaa ei rikota. Laskunumeroinnin, hyväksynnän, snapshotin ja auditoinnin tarkempi periaate on kuvattu dokumentissa `docs/architecture/invoice-approval-numbering-plan.md`.

Käytetyn sarjan hallittu korvaaminen näytetään samassa näkymässä erillisenä
Invoicingin omistamana kaksivaiheisena poikkeustoimintona. Company Settings
ei muodosta teknistä sarja-avainta, laske turvallista aloitusnumeroa eikä
päättele aktivoinnin onnistumista paikallisesti. UI näyttää backendin
esikatselun, vaatii täsmällisen vahvistustekstin ja hakee aktivoinnin jälkeen
read-only-historian uudelleen. Vanhalle sarjalle ei tarjota muokkausta,
poistoa, resetointia tai uudelleenaktivointia.

Oma yritys omistaa yrityksen pankkitilien master datan. Ensimmäiset kentät ovat:

- `iban`
- `bic`
- `bankName`

Kentät ovat MVP:ssä valinnaisia. Kun pankkitiedot myöhemmin tarvitaan
hyväksytylle laskulle, Invoicing tallentaa laskulle maksutietojen snapshotin,
kuten `seller_iban`, `seller_bic` ja `seller_bank_name`. PDF, tulostus ja
sähköpostilähetys käyttävät hyväksytyn laskun snapshot-tietoja, eivät sen
hetkisiä muuttuvia Oma yritys -asetuksia.

Sähköpostin lähetysasetusten käyttäjälle näkyvä hallinta sijaitsee local-MVP:ssä
Oma yritys / Asetukset -kokonaisuudessa. Company Settings saa näyttää ja
muokata ei-salaisia asetuksia, kuten provider-valinnan, lähettäjän nimen,
lähettäjän sähköpostiosoitteen, username-arvon, testivastaanottajan ja tiedon
siitä, onko salaisuus asetettu. DNA SMTP:n host, portti ja implicit TLS
-turvallisuusmalli ovat backendin omistama kiinteä profiili.

Tavoiteltu käyttökokemus on, että käyttäjä voi myöhemmin määrittää oman
sähköpostitilinsä lähetysasetukset Ekyssä ja lähettää laskun suoraan
hyväksytyn laskun näkymästä. Tämä tarkoittaa backendin hallittua
SMTP/Gmail/Microsoft-provideria, ei webmail-käyttöliittymän automatisointia.

Company Settings ei saa näyttää, palauttaa API:ssa tai tallentaa näkyvään
tietokantakenttään SMTP-salasanaa, OAuth refresh tokenia tai muuta
sähköpostisalaisuutta. Salaisuuksien hallinta ja email-providerien tarkka malli
on kuvattu dokumentissa
`docs/architecture/email-delivery-and-secrets-plan.md`.

Asiakaskortissa on Hinnoittelu-osio asiakaskohtaista tuntihintaa varten.

Asiakaskortin tuntihintakentän ohjeteksti voi olla:

```text
Jos kenttä jätetään tyhjäksi, käytetään oman yrityksen oletustuntihintaa.
```

Käyttöliittymä saa ehdottaa tuntihintaa ja auttaa käyttäjää ymmärtämään,
mistä ehdotus tulee. Käyttäjän hyväksymä yksikköhinta välitetään laskurivillä
eksplisiittisesti. Backend validoi syötteen ja laskee laskun auktoritatiiviset summat;
se ei päättele piilossa eri hintaa laskuriville.

## Turvallisuus

Company Settings sisältää yrityksen omaa liiketoimintadataa.

Backend tarkistaa yrityksen vahvistetusta `ActorContext`-kontekstista ja
muutoksen nimetystä permissionista nykyisen sopimuksen mukaan. Myöhempi
usean käyttäjän jäsenyysmalli ei korvaa tai siirrä tätä nykyistä rajaa.

Frontend voi piilottaa toimintoja, mutta backend tekee lopullisen käyttöoikeuspäätöksen.

Oman yrityksen tietoja ei saa vuotaa toisen yrityksen käyttäjille.

## Rajataan Myöhemmäksi

Ei lisätä nykyiseen Company Settings MVP:hen ilman erillistä päätöstä:

- useita pankkitilejä
- verkkolaskuasetuksia
- OVT-tunnusta
- verkkolaskuoperaattoria
- useita hinnastoja
- tuoterekisteriä
- työroolikohtaisia hintoja
- työntekijäkohtaisia hintoja
- laskutusta
- dokumenttipohjia

ALV-kannat, maksuasetukset ja numerointiasetukset ovat Invoicing-moduulin
asetuksia, vaikka niiden lomakkeet näytetään local-MVP:ssä Oma yritys
-näkymässä. ALV-kantojen ensimmäinen yrityskohtainen hallintapolku on
toteutettu. Muutos ei päivitä hyväksyttyjen laskujen ALV-snapshotteja.

## Toimitettujen laskujen paikallinen PDF-kopio

Oma yritys -näkymä voi näyttää desktop-only-hallintapaneelin toimitettujen
laskujen valinnaiselle PDF-kopiolle. Paneelin sijainti Company Settings
-näkymässä ei tee asetuksesta Company Settings -master dataa.

Electron main omistaa konekohtaisen raakapolun, native-kansionvalinnan,
asetustiedoston, retry-journalin ja kansion avaamisen. Renderer saa vain
turvallisen näyttönimen, enabled-tilan, odottavien määrän, viimeisimmän
onnistumisajan ja sallitun virhekoodin. Selainversio näyttää vain
desktop-saatavuuden eikä jäljittele tiedostojärjestelmätoimintoa.

Valittu kansio otetaan käyttöön vasta, kun Electron main on todistanut siinä
saman exclusive temp + write + `fsync` + hard-link -finalisoinnin, jota oikea
laskuarkistointi käyttää. Epäonnistunut probe ei tallenna konekohtaista
asetusta eikä paljasta polkua rendererille tai virhevastaukseen.

Tarkka malli on dokumentissa
`docs/architecture/local-invoice-pdf-archive-plan.md`.

## Varmuuskopiointi ja palautus Oma yritys -näkymässä

Oma yritys -näkymä voi näyttää desktop-only-kortin
`Varmuuskopiointi ja palautus`. Sijainti ei tee backup-salasanasta,
backup-artifactista, palautuspisteestä, konekohtaisesta polusta tai
restore-journalista Company Settings -master dataa.

Company Settings -tauluun ei tallenneta:

- backup-salasanaa tai johdettua avainta
- `.ekybackup`-artifactia tai sen payloadia
- palautuspisteen salattua dataa tai `safeStorage`-avainta
- backup-, restore- tai activation-journalia
- käyttäjän valitsemaa raakaa tiedostopolkua

Electron main omistaa native-dialogit ja privileged tiedosto-operaatiot.
Renderer saa vain turvallisen tilan sekä nimetyt backup-, inspect- ja
restore-capabilityt. Selainversio ei jäljittele paikallista
tiedostojärjestelmätoimintoa.

Arkkitehtuurirajat on kuvattu ADR-0009:ssä ja dokumentissa
`docs/architecture/local-backup-and-restore-plan.md`.

Desktop-only Backup/Restore-kortti on toteutettu. Se näyttää turvallisen tilan
ja käyttää Electron mainin omistamia native-dialogeja, kertakäyttöistä
salasanaikkunaa, inspector- ja restore-capabilityja. Selainversio näyttää
ominaisuuden desktop-saatavuuden eikä tarjoa rikkinäisiä tiedostopainikkeita.
Tämä UI-sijainti ei siirrä backup- tai recovery-dataa Company Settings
-master dataan.

Nämä ovat todennäköisiä tulevia tarpeita, mutta ne eivät kuulu ensimmäiseen suunnitteluvaiheeseen.

## Suhde Muihin Dokumentteihin

Liittyvät dokumentit:

- `AGENTS.md`
- `docs/architecture/module-boundaries.md`
- `docs/architecture/dependency-policy.md`
- `docs/architecture/invoicing-workflow-boundaries.md`
- `docs/modules/customers.md`
- `docs/modules/invoicing.md`
- `docs/architecture/customer-overview-plan.md`
- `docs/architecture/company-settings-implementation-plan.md`
- `docs/architecture/invoice-print-data-foundation-plan.md`
- `docs/architecture/local-backup-and-restore-plan.md`
- `docs/architecture/local-invoice-pdf-archive-plan.md`
- `docs/decisions/ADR-0009-local-backup-encryption-and-recovery-points.md`
