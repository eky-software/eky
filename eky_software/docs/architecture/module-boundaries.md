# Moduulien rajat ja vastuut

Tämä dokumentti määrittelee Eky-järjestelmän moduulien vastuut ja rajat.

Tavoitteena on estää se, että kaikki alkaa riippua kaikesta.

## Periaate

Jokainen moduuli omistaa oman datansa, sääntönsä ja käyttötapauksensa.

Toinen moduuli ei saa muuttaa suoraan toisen moduulin sisäistä dataa.

Moduulien välinen kommunikaatio tapahtuu selkeiden rajapintojen, palveluiden, DTO-rakenteiden tai myöhemmin tapahtumien kautta.

## Customers

Customers-moduuli omistaa asiakkaat.

Vastuut:

- asiakkaan perustiedot
- yhteystiedot
- laskutusosoitteet
- asiakashistoriaan liittyvät viittaukset
- asiakkaan tila

Customers-moduuli ei omista:

- laskuja
- työmääräyksiä
- varastosaldoja
- tuntikirjauksia
- materiaalikirjauksia

Invoicing, Work Orders, Inventory, Reporting tai muut moduulit eivät saa kirjoittaa customers-moduulin omistamaan asiakasdataan suoraan.

Ensimmäinen rajattu Customer create/list local -toteutuspala on kuvattu dokumentissa `docs/architecture/customer-vertical-slice-plan.md`.

Customers-moduuli omistaa asiakaskohtaisen tuntihintaohituksen.

Oman yrityksen oletustuntihinta ei kuulu customers-moduulille.

## Company Settings

Company Settings tarkoittaa ohjelmaa käyttävän yrityksen omia tietoja ja oletusasetuksia.

Käyttäjälle näkyvä nimi voi olla esimerkiksi Oma yritys.

Vastuut:

- oman yrityksen perustiedot
- oman yrityksen yhteystiedot
- oman yrityksen osoite
- oman yrityksen Y-tunnus
- oletustuntihinta
- oman yrityksen yleiset oletukset

Company Settings ei omista:

- asiakkaita
- asiakaskohtaisia tuntihintaohituksia
- kohteita
- työmääräyksiä
- tuntikirjauksia
- materiaalikirjauksia
- laskuja
- laskurivejä
- laskulla käytettyjä snapshot-arvoja

Invoicing voi myöhemmin lukea oman yrityksen tietoja laskun muodostuksessa, mutta laskulla käytetyt tiedot tallennetaan laskutuksen snapshotiksi.

Customers voi lukea oletustuntihinnan käyttöliittymän ohjetekstiä tai hinnoittelun esikatselua varten, mutta customers-moduuli ei omista oletustuntihintaa.

Käyttäjälle näkyvä Asetukset-osio voi koota usean moduulin asetuksia samaan navigaatioon. Tämä ei muuta datan omistajuutta: Invoicing omistaa ALV-kannat, maksuehdot, numerointisarjat ja tilikauden.

## Activity

Activity tarjoaa vain lukuun tarkoitetun koontinäkymän tärkeimmistä
liiketoimintatapahtumista.

Activity ei omista audit-kirjoituksia, audit-tauluja, teknisiä lokeja eikä
liiketoimintadataa. Customers, Company Settings ja Invoicing omistavat omat
audit-tapahtumansa sekä niiden yritysrajatut reader-portit. Activity yhdistää
vain näiden porttien turvalliset projektiot.

Activity ei saa importata omistajamoduulien infrastructure-, repository- tai
HTTP-koodia. Julkinen projektio ei sisällä raakaa audit-metadataa,
kenttäarvoja, yhteystietoja, actor-tunnisteita eikä teknisiä virheitä.

Tarkempi vastuu on kuvattu dokumentissa `docs/modules/activity.md`.

## Diagnostics

Diagnostics on Activitysta erillinen tekninen, vain lukuun tarkoitettu
projektio. Se lukee ainoastaan compositionissa annetusta kiinteästä Eky
logs-rootista ja näyttää operational- sekä security-eventtien rajatun ytimen.

Diagnostics ei omista business auditia, lokien kirjoittamista,
liiketoimintadataa, lokikansion avaamista tai tukipaketin tallennusta.
Desktop-capabilityt kuuluvat Electron mainille.

Tarkempi vastuu on kuvattu dokumentissa `docs/modules/diagnostics.md`.

## Sites

Sites tarkoittaa kohteita tai työmaita.

Vastuut:

- kohteen perustiedot
- kohteen osoite
- kohteen asiakasviittaus
- kohteen tila
- kohteeseen liittyvät työviittaukset

Sites ei omista:

- asiakkaan perustietoja
- laskun muodostusta
- työntekijöiden käyttäjätietoja
- varastosaldoja

Kohde on laskutuksessa ja työmääräyksessä valinnainen tarkennus. Lasku voidaan muodostaa ilman kohdetta.

## Sales

Sales voi myöhemmin omistaa myyntiprosessin.

Vastuut mahdollisesti myöhemmin:

- liidit
- tarjoukset
- tilaukset
- tarjouspohjat
- myyntivaiheet

Sales ei ole ensimmäisen MVP:n päämoduuli.

## Work Orders

Work Orders omistaa työmääräykset.

Vastuut:

- mitä työtä tehdään
- missä kohteessa työ tehdään
- kuka työn tekee tai vastaa siitä
- työn tila
- aikataulu
- viittaukset työmääräykseen liittyviin kirjauksiin

Work Orders ei omista:

- laskun lopullista muodostusta
- asiakkaan perustietoja
- varaston saldoja

Work Orders on valinnainen toiminnanohjaus- ja kenttätyöpolku. Laskutus ei saa edellyttää työmääräystä.

## Work Reports

Work Reportsin omistajuus on hyväksytty; moduulin toteutus on suunnitteilla.

Work Reports omistaa työraporttiasiakirjan ja sen toimistokäsittelyn:

- muuttumaton työntekijän alkuperäinen ja raportin dokumenttirivit
- valinnainen paikallinen sisältötyöversio työ- ja tarvikeriveineen
- erilliset toimiston lisätiedot, paikallinen käsittelytila ja oma audit

Raportin rivit eivät ole itsenäisiä työajanseuranta-, varasto- tai
laskutustapahtumia. Work Reports ei omista asiakas- tai kohdemasteria,
työmääräyksiä, itsenäisiä työaika- ja materiaalitapahtumia eikä laskuja.
Raportti voi syntyä ilman työmääräystä tai kohdemasteriin tehtyä liitosta.
Tulevat yhteydet kulkevat moduulien julkisten sopimusten kautta.

[Work Reportsin vastuu](../modules/work-reports.md) ·
[Työraporttien suunnitelma](work-reports/README.md)

## Work Entries

Work Entries omistaa itsenäiset operatiiviset tunti- ja työaikakirjaukset.
Työraporttiasiakirjan sisäiset työrivit kuuluvat Work Reportsille;
niiden mahdollinen myöhempi muuntaminen työaikatapahtumiksi tarvitsee
oman sovitun sopimuksensa ja lähdeviitteen.

Vastuut:

- työntekijän kirjaama aika
- päivämäärä
- kohde
- työmääräys
- kuvaus
- hyväksyntätila
- synkronointitila mobiilissa myöhemmin

Work Entries ei muodosta lopullista laskua yksin.

## Material Entries

Material Entries omistaa työmaalle kirjatut itsenäiset materiaalitapahtumat.
Työraporttiasiakirjan sisäiset tarvikerivit kuuluvat Work Reportsille;
niiden mahdollinen myöhempi muuntaminen materiaalitapahtumiksi tarvitsee
oman sovitun sopimuksensa ja lähdeviitteen.

Vastuut:

- mitä materiaalia käytettiin
- määrä
- yksikkö
- kohde
- työmääräys
- mahdollinen laskutettava hinta
- hyväksyntätila

Material Entries ei ole sama asia kuin Inventory.

## Inventory

Inventory omistaa varastonhallinnan.

Vastuut mahdollisesti myöhemmin:

- tuotteet
- saldot
- varastopaikat
- ostot
- varaukset
- inventointi

Inventory ei ole ensimmäisen MVP:n päämoduuli.

## Invoicing

Invoicing omistaa laskutuksen.

Vastuut:

- laskuluonnokset
- laskut
- laskurivit
- ALV-käsittely
- maksuehdot
- laskun tilat
- hyvityslaskut myöhemmin
- laskunumerointi
- numerointisarjat
- tilikauden laskutuskäyttö
- ALV-kannat ja maksuehdot
- alennussäännöt
- laskutuksen audit trail

Invoicing voi lukea asiakas-, kohde-, työ- ja materiaalidataa rajapintojen kautta, mutta ei saa muuttaa toisen moduulin omistamaa dataa suoraan.

Invoicing toimii myös itsenäisesti: manuaalinen lasku voidaan luoda suoraan asiakkaalle ilman kohdetta, työmääräystä, tuntikirjausta tai materiaalikirjausta.

Työmääräyksistä ja hyväksytyistä kirjauksista voidaan myöhemmin muodostaa laskuehdotuksia, mutta lopullinen lasku syntyy aina Invoicing-moduulin hallitun prosessin kautta.

Laskutuksen ja valinnaisen työnohjauspolun tarkempi rajaus on kuvattu dokumentissa `docs/architecture/invoicing-workflow-boundaries.md`.

## Reporting

Reporting omistaa raporttinäkymät ja koosteet.

Vastuut:

- dashboardit
- raportit
- vienti Exceliin tai PDF:ään
- käyttöoikeudet raportteihin

Reporting ei omista lähdedataa, vaan lukee muiden moduulien tarjoamaa dataa.

## Auth ja Permissions

Auth vastaa käyttäjän tunnistamisesta.

Permissions vastaa siitä, mitä käyttäjä saa tehdä.

Frontend voi piilottaa toimintoja, mutta backend tekee lopulliset käyttöoikeuspäätökset.

## AI-agentit

AI-agentit eivät omista liiketoimintadataa.

AI-agentit voivat tulevaisuudessa kutsua palveluita, mutta ne eivät saa ohittaa moduulirajoja.

## Laskun hyväksynnän rajattu snapshot-luku

Invoicingin hyväksyntäadapterin `SqliteInvoiceApprovalSnapshotReader` saa
lukea `customers`- ja `company_settings`-tauluja suoraan parametrisoidulla,
`companyId`:llä rajatulla SQL:llä saman hyväksyntätransaktion sisällä.
Se ei kirjoita lähdemoduulien tauluihin eikä siirrä master-datan omistajuutta.
Poikkeus säilyttää hyväksynnän snapshotin atomisuuden; se ei anna muille
lukijoille oikeutta ohittaa moduulien nimettyjä reader-portteja.

Tämä nykyinen persistence-poikkeus arvioidaan erikseen ennen tietokantapinon
irrottamista, pilvisynkronointia tai moduulien eriyttämistä. Sitä ei muuteta
composition-siirron tai dokumentaation siivouksen sivuvaikutuksena.
Alkuperäinen havainto säilyy
[heinäkuun auditoinnissa](current-module-conformance-audit.md#invoicing)
päivättynä taustana; tämä osio omistaa voimassa olevan rajauksen.

## Rajojen rikkominen

Moduulirajan rikkomista ovat esimerkiksi:

- laskutus muuttaa asiakkaan perustietoja suoraan
- frontend kirjoittaa tietokantaan
- repository päättää laskun hyväksymisestä
- raportointi muuttaa lähdedataa
- AI-agentti kirjoittaa suoraan tietokantaan

Jos moduuliraja tuntuu estävän järkevän työn, rajaa muutetaan dokumentoidulla päätöksellä, ei oikopolulla.

Uuden moduulin rajat, cross-module-luku- ja kirjoituspolut sekä testit käydään
läpi dokumentin `docs/architecture/new-module-implementation-checklist.md`
avulla ennen toteutuksen laajentamista.
