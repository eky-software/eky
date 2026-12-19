# Laskun Hyväksyntä Ja Numerointi

Tämä dokumentti määrittää laskun hyväksyntä-, laskunumerointi-, snapshot-,
audit- ja local/cloud-periaatteet ennen varsinaista toteutusta.

Tämä dokumentti koskee vaihetta, jossa tallennetusta laskuluonnoksesta tulee
hyväksytty lasku. Luonnoksen luonti, muokkaus ja automaattitallennus on kuvattu
dokumentissa `docs/architecture/invoicing-mvp-implementation-plan.md`.

Käytetyn laskunumerosarjan hallittu korvaaminen uudella, vanhan sarjan
säilyttävällä sarjalla on suunniteltu dokumentissa
`docs/architecture/invoice-numbering-series-transition-plan.md`. Kyseinen
poikkeuspolku ei ole numeroinnin resetointi tai käytetyn sarjan muokkaus.

Hyväksytyn laskun katselu-, print- ja PDF-polun tarvitsemat tarkemmat myyjä-,
asiakas-, vastaanottaja-, toimitus- ja maksutietojen snapshotit on kuvattu
dokumentissa `docs/architecture/invoice-print-data-foundation-plan.md`.

## Periaate

Laskuluonnoksesta tulee hyväksytty lasku vain käyttäjän tietoisella toiminnolla.

Hyväksyntä ei tapahdu:

- automaattitallennuksessa
- tavallisessa tallennuksessa
- luonnoksen avaamisessa
- luonnoksen esikatselussa
- laskurivien tai summien muokkauksessa

### Julkaisukelpoisuuden portti

Hyväksyntä ja uudelleenhyväksyntä vaativat, että hyväksytylle laskulle
snapshotattavat myyjän, asiakkaan, vastaanottajan ja maksamisen perustiedot
ovat valmiit. Vähimmäisrajat ovat:

- myyjän nimi, Y-tunnus, ALV-tunnus, täydellinen osoite ja IBAN
- asiakkaan nimi ja täydellinen osoite
- laskun vastaanottajan nimi ja täydellinen osoite

Invoicing tarkistaa tämän backendissä snapshot-datasta ennen
laskunumerosarjan etenemää, invoice- tai line-rivejä, draft-linkitystä ja
auditia. Epäonnistuminen palauttaa vain turvallisen puutteellisten tietojen
virheen eikä paljasta snapshot-arvoja. Julkaisukelpoisuuden portti ei estä
Company Settings- tai Customer-master-datan keskeneräistä tallentamista; se
estää vain virallisen laskun muodostamisen keskeneräisistä tiedoista.

Käyttöliittymän ennakkotarkistus käyttää yritysrajattua read-only-read modelia,
joka palauttaa vain valmiustilan ja nimetyt puutekoodit. Tarkistus varmistaa
myös, että yrityksellä on aktiiviset laskunumerointiasetukset. UI ohjaa
puuttuvan asetuksen Oma yritys -näkymään ennen hyväksyntävahvistusta.
Ennakkotarkistus ei varaa numeroa, kirjoita auditia tai palauta snapshot- tai
master-dataa. Sen tulos ei kelpaa hyväksyntävaltuutukseksi: hyväksyntä ja
uudelleenhyväksyntä tarkistavat numeroinnin ja saman Invoicing-domain-säännön
aina uudelleen transaktion sisällä ennen ensimmäistä kirjoitusta.

Ensimmäinen toteutus voi sisältää yksittäisen luonnoksen hyväksyntätoiminnon:

```text
Laskuluonnoslomake
  -> Hyväksy laskuksi
```

Myöhemmän vaiheen toteutus voi sisältää myös koottuja hyväksyntätoimintoja:

```text
Laskutusluonnoslista
  -> valitse useita luonnoksia
    -> Hyväksy valitut laskuiksi
```

Koottu hyväksyntä käyttää samoja backendin application/domain-polkuja kuin
yksittäinen hyväksyntä. Se ei saa ohittaa validointia, numerointia,
snapshotteja, transaktiota, käyttöoikeuksia tai auditointia.

Koottu hyväksyntä esivalidoi myöhemmin kaikki valitut luonnokset. Jos yksikin
luonnos on virheellinen, hyväksyntää ei tehdä osittain. Käyttäjälle näytetään
korjattavat luonnokset.

## Laskunumero

Virallinen laskunumero annetaan vasta hyväksyntätilasiirtymässä.

Luonnoksella on vain tekninen `draftId`. Luonnoksella ei ole virallista
laskunumeroa.

```text
Draft:
- tekninen id / draftId
- ei virallista laskunumeroa

Approved invoice:
- tekninen id / invoiceId
- virallinen laskunumero
- viitenumero
```

Frontend ei koskaan muodosta lopullista laskunumeroa.

Laskunumero muodostetaan backendissä hyväksyntä-application servicen kautta.
Backend tarkistaa yritysrajauksen, numerointisarjan, uniikkiuden ja
hyväksyttävän muodon.

## Viitenumero

Ensimmäisessä hyväksyntävaiheessa hyväksytylle laskulle muodostetaan suomalainen
kotimainen viitenumero (`referenceNumberType = finnishDomestic`).

Viitenumeron pohjana käytetään hyväksyntätransaktiossa muodostettua
virallista laskunumeroa. Pohja-arvoa ei saa siivota hiljaisesti: jos
laskunumero ei ole puhtaasti numeerinen, hyväksyntä epäonnistuu hallitusti.

Viitenumero muodostetaan 7-3-1-painotuksella oikealta vasemmalle. Tarkistusnumero
lasketaan kaavalla `(10 - (sum % 10)) % 10`, ja lopullinen viitenumero on
laskunumero sekä tarkistusnumero ilman välilyöntejä.

Esimerkkejä:

- `123 -> 1232`
- `1234 -> 12344`
- `12345 -> 123453`

Viitenumero tallennetaan hyväksytylle laskulle samassa transaktiossa kuin
laskunumero, snapshotit, laskurivit ja audit-tapahtuma. Frontend ja API-client
eivät muodosta viitenumeroa lopullisena totuutena.

Hyväksytyn laskun lukupolku `GET /invoices/:id` palauttaa viitenumeron
hyväksytyn laskun snapshotista. Lukupolku ei muodosta viitenumeroa uudelleen
eikä hae laskulla näkyviä tietoja master-datasta.

## Maksutiedot Ja Snapshot

Oman yrityksen pankkitiedot kuuluvat Company Settings -master dataan, mutta
hyväksytylle laskulle tallennetaan maksutietojen snapshot.

Company Settings / Oma yritys omistaa pankkitilien master datan:

- `iban`
- `bic`
- `bankName` valinnaisena

Invoicing omistaa hyväksytylle laskulle tallennetun maksutietojen snapshotin.
Hyväksytylle laskulle tallennetaan ensimmäisessä print-data foundation
-vaiheessa esimerkiksi:

- `company_iban_snapshot`
- `company_bic_snapshot`
- `company_bank_name_snapshot`
- `late_payment_interest_basis_points`
- `reminder_period_days`

Näitä tietoja ei saa hakea vain PDF:n luontihetkellä. PDF, tulostus ja
sähköpostilähetys käyttävät hyväksytyn laskun snapshot-tietoja, eivät sen
hetkisiä muuttuvia yritysasetuksia.

Viivästyskorko ja huomautusaika ovat Invoicing-moduulin laskutusasetuksia.
Käyttäjä voi ylläpitää oletusviivästyskorkoa ja oletushuomautusaikaa Oma yritys
/ Laskutusasetukset -näkymässä, mutta hyväksytty lasku käyttää aina laskulle
valittua ja hyväksynnässä snapshotattua arvoa.

Maksutietojen marssijärjestys:

1. viitenumero hyväksyntätransaktioon
2. Hyväksy laskuksi -UI näyttää laskunumeron ja viitenumeron
3. Oma yritys / Laskutusasetukset näyttää oletusviivästyskoron ja huomautusajan
4. hyväksyntä snapshottaa Oma yritys -pankkitiedot
5. hyväksytty lasku snapshottaa laskulla käytetyt pankkitiedot, viivästyskoron ja huomautusajan
6. hyväksytyn laskun katselu ja print-layout
7. PDF
8. sähköpostilähetys

PDF:n muodostaminen on hyväksynnän jälkeinen dokumentointivaihe, ei
lähetysmerkintä. Local-MVP:ssä PDF:n metadata tallennetaan
`invoice_documents`-tauluun ja binääritiedosto paikalliseen storage-polkuun.
PDF muodostetaan vain hyväksytyn laskun snapshotista.

Nykyinen [sisältörevisiosopimus](#muuttumaton-sisältörevisio) korvaa vanhan
reopen-poistomallin. Reopen, reapproval ja legacy-siirtymä on määritelty
[tämän dokumentin omassa kohdassa](#reopen-ja-vanhan-sisällön-siirtymä).
B:n ketju on hyväksytty; vanhat välivaiheiden puutteet eivät ole nykyisiä
avoimia toteutuskäskyjä.

## Tilat Ja Muokkaaminen

Alustava tilamalli:

```text
draft
  -> approved
    -> sent
      -> maksutila ja hyvitykset erillisinä projektioina
```

`draft`:

- saa muokata
- saa poistaa
- ei sisällä virallista laskunumeroa
- automaattitallennus on sallittu

`approved`:

- laskunumero on annettu
- lasku on sisäisesti hyväksytty
- laskua ei saa poistaa
- laskunumero ei muutu
- laskua voi korjata hallitusti ennen lähetystä erikoistapauksessa
- korjaus auditoidaan

`sent`:

- laskun sisältöä ei saa enää muuttaa
- laskunumero ei muutu
- laskua ei poisteta
- virhe korjataan hyvityslaskulla

Hyväksytyn mutta lähettämättömän laskun muokkaus ei ole vapaa luonnosmuokkaus.
Se on erillinen hallittu korjaustoiminto.

Mahdollinen UI-varoitus myöhemmin:

```text
Tämä lasku on jo hyväksytty ja sillä on laskunumero.
Muokkaus kirjataan tapahtumahistoriaan.
Jatketaanko?
```

## Virheen Korjaus

Jos lasku on `draft`-tilassa:

- korjataan muokkaamalla luonnosta
- tai poistetaan luonnos

Jos lasku on `approved` mutta ei vielä `sent`:

- voidaan sallia hallittu korjaus ennen lähetystä
- laskunumero ei muutu
- korjaus auditoidaan
- nykyisessä local-MVP:ssä tämä tehdään palauttamalla hyväksytty lasku
  sisäiseen `reopened_for_edit`-tilaan
- hyväksytyn laskun lähdeluonnos vapautetaan muokattavaksi poistamalla sen
  `approved_invoice_id`- ja `approved_at`-lukitusarvot
- hyväksytty lasku ei näy hyväksyttyjen laskujen listalla silloin, kun sen
  sisäinen tila on `reopened_for_edit`
- uudelleenhyväksyntä päivittää saman `invoices`-rivin, säilyttää
  laskunumeron ja viitenumeron, korvaa rivit/snapshotit ja kirjaa auditiksi
  `invoice.reapproved`
- käyttäjän UI-toiminto voi olla esimerkiksi `Muokkaa laskua`

Jos lasku on `sent`:

- sisältöä ei muuteta
- virhe korjataan hyvityslaskulla
- hyvityslaskua ei toteuteta tässä vaiheessa

## Laskunumeroinnin Omistajuus Ja UI-Sijainti

Käyttäjän näkökulmasta laskunumeroinnin asetukset voivat näkyä Oma yritys /
Asetukset -kokonaisuuden alla:

```text
Oma yritys
  -> Laskutusasetukset
    -> Laskunumerointi
```

Domain-omistajuuden näkökulmasta laskunumerointi kuuluu Invoicing-moduulille.

```text
UI-sijainti:
Company Settings / Oma yritys / Asetukset

Domain-omistaja:
Invoicing
```

Company Settings tai laajempi Asetukset-UI voi näyttää ja hallita
laskutusasetuksia käyttäjälle. Se ei tarkoita, että Company Settings omistaisi
laskunumeroinnin liiketoimintasäännöt.

Invoicing omistaa:

- laskunumeroinnin liiketoimintasäännöt
- numerointisarjat
- tilikauden laskutuskäytön
- numeron varauksen
- numerointisarjan etenemisen
- numeroinnin validoinnin

## Numerointimallit

Ensimmäinen toteutus suunnitellaan niin, että vähintään seuraavat mallit ovat
mahdollisia. Tarkka ensimmäisen koodivaiheen kenttämalli päätetään erillisessä
toteutustehtävässä.

### Malli A: Tilikausivuosi Ja Juokseva Numero

Esimerkkejä:

```text
20270001
2027000001
2027-0001
```

Mahdollisia asetuksia:

- `fiscalYearStartMonth`
- `fiscalYearLabel` valitsee tilikauden alkamisvuoden (`start`) tai päättymisvuoden (`end`)
- `sequencePadding`
- `firstSequenceNumber`
- mahdollinen `prefix` tai `separator` myöhemmin

Esimerkki:

```text
fiscalYearStartMonth = 1
sequencePadding = 4
firstSequenceNumber = 1

2027-01-01 -> 20270001
2027-01-02 -> 20270002
```

Tilikausittaisessa numeroinnissa laskupäivä määrää kauden. Sama vuosiluku
tulee laskunumeron alkuun ja juoksevan numeron avaimen vuosiosaan. Oletus
on alkamisvuosi. Kun aloituskuukausi on joulukuu ja valinta on
päättymisvuosi, koko jakso 1.12.2026–30.11.2027 käyttää vuotta 2027.
Tammikuussa alkavan kauden molemmat valinnat antavat saman vuoden.
Nelimerkkisen vuosiosan ylitys hylätään ennen varausta.

Seuraavat helmikuun esimerkit käyttävät alkamisvuotta.

```text
fiscalYearStartMonth = 2

2027-01-31 -> kuuluu vielä tilikauteen 2026
2027-02-01 -> kuuluu tilikauteen 2027
```

Tällä mallilla:

```text
2027-01-31 -> 202600xx
2027-02-01 -> 20270001
```

### Malli B: Pelkkä Juokseva Numerointi

Esimerkkejä:

```text
1
2
3
```

tai:

```text
1000
1001
1002
```

Mahdollisia asetuksia:

- `firstSequenceNumber`
- `sequencePadding` tarvittaessa
- ei pakollista vuosiosaa

### Malli C: Kalenterivuosi Ja Juokseva Numero

Kalenterivuosimallissa vuosiosa tulee suoraan laskupäivän kalenterivuodesta.
Se ei seuraa tilikauden aloituskuukautta.

Esimerkkejä:

```text
invoiceDate = 2027-01-31
sequencePadding = 4
sequenceNumber = 1
-> 20270001
```

```text
invoiceDate = 2027-12-31
sequencePadding = 4
sequenceNumber = 42
-> 20270042
```

```text
invoiceDate = 2028-01-01
sequencePadding = 4
sequenceNumber = 1
-> 20280001
```

Kalenterivuosimallin ja tilikausimallin ero:

```text
fiscalYearStartMonth = 2
invoiceDate = 2027-01-31
sequencePadding = 4
sequenceNumber = 1

fiscalYearSequence -> 20260001
calendarYearSequence -> 20270001
```

## Numeroinnin Pysyvyysmallin Pohja

Ensimmäinen persistence-pohja erottaa numeroinnin asetukset ja sarjan
etenemän omiin tauluihinsa.

Numerointiasetuksia voidaan hallita erillään hyväksytyistä laskuista.
Virallinen numeron varaus tapahtuu vasta hyväksyntätransaktiossa, samassa
kokonaisuudessa hyväksytyn laskun snapshotin, laskurivien, audit-tapahtuman ja
luonnoksen lukituksen kanssa.

### `invoice_numbering_settings`

`invoice_numbering_settings` tallentaa yrityskohtaiset numerointiasetukset
sarjalle.

Alustavat kentät:

- `company_id`
- `series_key`
- `mode`
- `fiscal_year_start_month`
- `sequence_padding`
- `first_sequence_number`
- `created_at`
- `updated_at`

`series_key` erottaa mahdolliset tulevat numerointisarjat toisistaan.
Ensimmäisessä MVP-vaiheessa käytetään oletussarjaa, esimerkiksi `default`.

`company_id` ja `series_key` muodostavat yhdessä uniikin asetusrivin.

### `invoice_number_sequences`

`invoice_number_sequences` tallentaa sen, mihin asti tietty numerointisarja on
edennyt tietyssä scope-rajauksessa.

Alustavat kentät:

- `company_id`
- `series_key`
- `sequence_scope`
- `last_sequence_number`
- `created_at`
- `updated_at`

`sequence_scope` määräytyy numerointimallin ja laskun päiväyksen perusteella:

```text
plainSequence
  -> plain

calendarYearSequence + invoiceDate 2027-01-31
  -> calendar-year:2027

fiscalYearSequence + fiscalYearStartMonth 2 + invoiceDate 2027-01-31
  -> fiscal-year:2026

fiscalYearSequence + fiscalYearStartMonth 2 + invoiceDate 2027-02-01
  -> fiscal-year:2027
```

`company_id`, `series_key` ja `sequence_scope` muodostavat yhdessä uniikin
sarjatilan.

`last_sequence_number` on viimeksi varattu numero kyseisessä sarjassa ja
scope-rajauksessa. Jos sarjatilaa ei ole vielä olemassa, hyväksyntälogiikka voi
myöhemmin aloittaa asetusten `first_sequence_number`-arvosta.

`reserveInvoiceNumber`-tyyppinen application-palvelu voi testata ja kapseloida
seuraavan numeron ratkaisemisen, mutta hyväksyntävaiheessa numeron varaus pitää
ajaa samassa backendin hallitussa transaktiossa kuin invoice snapshot ja audit.
Sitä ei saa myöhemmin käyttää erillisenä "varaa ensin numero, hyväksy lasku
myöhemmin" -polkuna, koska epäonnistunut hyväksyntä voisi muuten kuluttaa
laskunumeron.

Hyväksyntätransaktio ei saa muodostaa numeroa UI:ssa, HTTP-reitissä tai
SQLite-adapterin omana liiketoimintalogiikkana. Numerointimalli, scope ja
seuraava numero päätetään Invoicing-domain/application-polussa.

## Hyväksytyn Laskun Persistence-Pohja

Ensimmäinen hyväksyntäpohja erottaa muokattavat laskuluonnokset ja hyväksytyt
laskut toisistaan.

Laskuluonnokset pysyvät `invoice_drafts`-taulussa. Hyväksytty lasku tallennetaan
erilliseen `invoices`-tauluun ja sen rivit `invoice_lines`-tauluun.

Ensimmäisessä toteutusvaiheessa `invoice_drafts.status` pysyy local-MVP:n
tallennusmallissa `draft`-arvona. Luonnos lukitaan hyväksynnän jälkeen
`approved_invoice_id`- ja `approved_at`-kentillä. Tämä pitää vanhan
luonnostaulun yksinkertaisena ja estää luonnoksen jatkomuokkauksen ilman, että
muokattava luonnos ja hyväksytty lasku sekoittuvat samaan tietomalliin.

Periaate:

```text
invoice_drafts
  -> approved_invoice_id
  -> approved_at

invoices
  -> status = approved
  -> invoice_number
  -> customer snapshot
  -> company snapshot
  -> totals snapshot

invoice_lines
  -> approved invoice line snapshots

invoice_audit_events
  -> invoice.approved
```

Luonnoksen päivitys- ja poistopolut eivät saa käsitellä luonnosta, jolla on
`approved_invoice_id`. Hyväksyttyä laskua ei poisteta luonnoksen poistopolulla.

Ensimmäinen audit-taulu on Invoicing-moduulin rajattu audit-pohja. Se ei vielä
korvaa myöhemmin mahdollisesti tarvittavaa laajempaa audit-ratkaisua.

## Numerointiasetusten Muokkaaminen

Ennen ensimmäistä hyväksyttyä laskua numerointiasetuksia voidaan muuttaa
vapaammin.

Kun vähintään yksi lasku on jo hyväksytty, numerointiasetusten muuttaminen
vaatii vahvan varoituksen ja käyttäjän erillisen varmistuksen.

Ensimmäisessä MVP-toteutuksessa tavallinen laskunumerointiasetusten tallennus
on tätä tiukempi:

```text
Jos numerointia ei ole vielä käytetty:
  asetuksia saa muuttaa normaalisti.

Jos numerointia on jo käytetty:
  asetuksia ei saa muuttaa, elleivät uudet arvot ole täsmälleen samat kuin nykyiset.
```

Sama-arvoinen tallennus saa olla idempotentti. Käytön jälkeistä muutosta ei
tehdä avaamalla tätä lomaketta tai muuttamalla vanhaa sarjaa. Toteutettu
poikkeuspolku luo uuden immutable-sarjan, todistaa backendissä
törmäyksettömän aloitusnumeron ja vaihtaa aktiivisen sarjan pointerin
atomisesti. Tarkka malli on kuvattu dokumentissa
`docs/architecture/invoice-numbering-series-transition-plan.md`.

Periaatteet:

- vanhoja laskunumeroita ei muuteta
- samaa laskunumeroa ei saa syntyä kahdesti samalle yritykselle ja sarjalle
- seuraavaa numeroa ei saa asettaa pienemmäksi kuin seuraava vapaa numero
- suurempi hyppy voidaan sallia vahvalla varoituksella
- suurempi rakennemuutos toteutetaan uutena numerointisarjana hallitun
  poikkeuspolun kautta
- muutos ei tapahdu vain vaihtamalla kenttiä, vaan vaatii vahvistetun toiminnon

Repository voi teknisesti tallentaa asetukset, mutta application/service-kerros
vastaa siitä, milloin muutokset ovat sallittuja. Kun numerointia on jo käytetty,
asetusten muuttaminen vaatii vahvistetun toiminnon, vahvat varoitukset ja
säännöt, jotka estävät numerohistorian rikkoutumisen.

Mahdollinen UI-varoitus myöhemmin:

```text
Laskunumerointia on jo käytetty.
Muutokset vaikuttavat tuleviin laskunumeroihin.
Aiemmin luotuja laskunumeroita ei muuteta.
Vahvista muutos erillisellä varmistuksella.
```

## Snapshotit Hyväksytyssä Laskussa

Hyväksyntä tallentaa laskulle snapshotin niistä tiedoista, joilla lasku
muodostui.

Periaate:

```text
Vanha hyväksytty lasku ei muutu, vaikka asiakas- tai yritystietoja muutetaan myöhemmin.
```

Asiakassnapshot voi sisältää:

- `customerId`
- `customerNumber`
- `customerName`
- `customerType`
- `businessId`
- `streetAddress`
- `postalCode`
- `city`
- `email`
- `phone`

Yrityssnapshot voi sisältää:

- `companyName`
- `businessId`
- `vatNumber`
- `streetAddress`
- `postalCode`
- `city`
- `email`
- `phone`

Laskusnapshot sisältää vähintään:

- `invoiceNumber`
- `referenceNumber`
- `referenceNumberType`
- `invoiceDate`
- `dueDate`
- `paymentTermDays`
- laskurivit
- määrät
- yksiköt
- yksikköhinnat
- alennukset
- ALV-kannat
- rivisummat
- ALV-erittelyn
- loppusumman

Print data foundation -vaiheessa mukaan lisättyjä snapshot-tietoja ovat:

- pankkitilin snapshot, kuten `company_iban_snapshot`, `company_bic_snapshot` ja `company_bank_name_snapshot`
- laskun vastaanottajan snapshot, myös silloin kun vastaanottaja on sama kuin asiakas
- toimitus- tai kohdetieto, kuten `delivery_address_text`

Myöhemmän vaiheen snapshot-tietoja voivat olla:

- verkkolaskuosoite
- laskutusosoite erikseen
- yrityksen logo
- lähetyskanava

Invoicing omistaa laskulle tallennetut snapshot-arvot. Snapshot ei siirrä
Customers- tai Company Settings -master-datan omistajuutta Invoicingille.

## Auditointi

Laskun hyväksyntä auditoidaan heti ensimmäisessä hyväksyntätoteutuksessa.

Auditointi ei jää myöhemmäksi, koska hyväksyntä, laskunumero ja snapshotit ovat
kriittisiä laskutustapahtumia.

Minimitason audit actionit:

```text
invoice.approved
invoice.edited_before_sending
invoice.sent myöhemmin
invoice.credited myöhemmin
```

Hyväksyntäauditin sisältö:

- `companyId`
- `actorUserId` tai local-MVP:ssa väliaikainen `local-user`
- `action = invoice.approved`
- `draftId`
- `invoiceId`
- `invoiceNumber`
- `fiscalYear` tarvittaessa
- `sequenceNumber` tarvittaessa
- `totalGrossCents`
- `createdAt`

Jos hyväksyttyä mutta lähettämätöntä laskua korjataan, siitä syntyy audit event:

```text
invoice.edited_before_sending
```

Tuotantovaiheessa `actorUserId` tulee oikeasta käyttäjähallinnasta.
Local-MVP:ssa voidaan käyttää väliaikaista `local-user`-arvoa, kunhan
rajauksen väliaikaisuus näkyy toteutuksessa ja testeissä.

Audit-rakenne voi ensimmäisessä vaiheessa olla Invoicing-moduulin rajattu
audit-toteutus tai myöhemmin päätettävä yleisempi audit-rakenne. Siitä ei saa
tehdä yleistä `utils`-, `events`- tai `common`-kaatopaikkaa.

## Transaktio

Laskun hyväksyntä tehdään yhdessä backendin hallitussa transaktiossa.

Samaan transaktioon kuuluvat:

- luonnoksen validointi
- myyjän, asiakkaan, vastaanottajan ja maksutietojen julkaisukelpoisuuden
  tarkistus ennen ensimmäistä kirjoitusta
- laskunumeron varaus
- viitenumeron muodostus
- invoice snapshotin luonti
- invoice line snapshotien luonti
- audit eventin luonti
- draftin linkittäminen hyväksyttyyn invoiceen

Periaate:

```text
BEGIN
  validate draft
  reserve invoice number
  create reference number
  create invoice snapshot
  create invoice lines snapshot
  create audit event
  link draft to invoice
COMMIT
```

Jos jokin vaihe epäonnistuu, osittaista hyväksyntää ei saa jäädä.

Local-MVP:n tavoite on, että epäonnistunut hyväksyntä ei kuluta laskunumeroa.
Cloud- ja monen laitteen mallissa numeron varauksen aukottomuus arvioidaan
erikseen, koska hajautettu numerointi voi vaatia eri kompromisseja.

Ensimmäisessä SQLite-toteutuksessa transaktio varmistaa, että numerointisarjan
etenemä, hyväksytty lasku, laskurivit, audit-tapahtuma ja luonnoksen
`approved_invoice_id`-linkki onnistuvat tai peruuntuvat yhdessä.

## Local Ensin, Cloud Myöhemmin

Local-MVP:

- yksi kone
- yksi local backend
- yksi SQLite-tietokanta
- laskunumero varataan backendissä SQLite-transaktiossa

Cloud myöhemmin:

- frontend ei muodosta numeroa
- cloud backend varaa numeron
- numeron varaus tehdään transaktiossa
- tenant/company-rajaus tarkistetaan backendissä

Monen laitteen offline-hyväksyntää ei ratkaista vielä tässä vaiheessa.

Tulevaisuuden mahdollisia suuntia:

- virallinen hyväksyntä vaatii yhteyden cloudiin
- laitteille varataan omia numerosarjoja tai numeroblokkeja

Tämä vaatii erillisen suunnitelman ennen toteutusta.

## Lakisidonnaiset Ja Kirjanpidolliset Tarkistukset

Ennen tuotantokäyttöä laskunumerointiin, ALV-käsittelyyn, laskun sisältöön,
laskujen säilytettävyyteen ja hyvityslaskuihin liittyvät vaatimukset
tarkistetaan ajantasaisista virallisista lähteistä tai kirjanpitäjän kanssa.

Tämä ei estä MVP:n teknistä toteutusta, mutta laskutusta ei pidetä
tuotantovalmiina ennen tätä tarkistusta.

## Toteutusjärjestys

Alustava toteutusjärjestys:

1. Päivitetään dokumentaatio ja hyväksytään säännöt.
2. Tehdään domain-testit numeroinnille ja tilikausilogiikalle.
3. Toteutetaan numerointiasetusten domain-malli.
4. Toteutetaan numerointiasetusten ja sarjatilan persistence-pohja:
   - `invoice_numbering_settings`
   - `invoice_number_sequences`
   - repository-portit
   - SQLite-adapterit
5. Toteutetaan laskun hyväksyntä domain/application-suunnittelun kautta.
6. Lisätään hyväksytyn laskun tietokantamigraatiot:
   - `invoices`
   - `invoice_lines`
   - `audit_events` tarvittaessa
7. Lisätään viitenumero hyväksyntätransaktioon.
8. Toteutetaan hyväksynnän repository-portit ja SQLite-adapterit.
9. Toteutetaan backend API hyväksynnälle.
10. Päivitetään api-client.
11. Toteutetaan UI yksittäisen luonnoksen hyväksyntään.
12. Ennen print/PDF-vaihetta toteutetaan data foundation -vaihe dokumentin `docs/architecture/invoice-print-data-foundation-plan.md` mukaisesti:
   - oman yrityksen ALV-tunnus
   - laskun vastaanottaja
   - toimitus- tai kohdetieto
   - maksutietojen ja osapuolitietojen laajennettu snapshot
13. Myöhemmin toteutetaan usean luonnoksen koottu hyväksyntä.
14. Myöhemmin toteutetaan `sent`-tila ja hyvityslasku.

## Testauslinja

Tuleva toteutus tarvitsee testit vähintään seuraaviin:

- tilikauden aloitus tammikuussa
- tilikauden aloitus helmikuussa
- tilikauden aloitus joulukuussa
- tilikauden vaihtumisen rajapäivä
- `sequencePadding = 4` tuottaa esimerkiksi `0001`
- `sequencePadding = 6` tuottaa esimerkiksi `000001`
- ensimmäinen numero `1`
- ensimmäinen numero `1000`
- sama laskunumero ei saa syntyä kahdesti samalle yritykselle ja sarjalle
- luonnos ei saa laskunumeroa
- hyväksyntä antaa laskunumeron
- hyväksyntä luo snapshotit
- hyväksyntä luo audit eventin
- epäonnistunut hyväksyntä ei saa kuluttaa laskunumeroa Local-MVP:ssa
- lähetettyä laskua ei saa muokata
- hyväksytyn mutta lähettämättömän laskun korjaus auditoidaan

## Rajataan Myöhemmäksi

Ei toteuteta tässä vaiheessa:

- hyvityslaskua
- laskun lähetystä
- PDF-tulostusta
- sähköpostilähetystä
- verkkolaskua
- maksusuoritusten kohdistusta
- monen laitteen offline-hyväksyntää
- koko asetuskeskuksen toteutusta
- usean luonnoksen koottua hyväksyntää


## Muuttumaton sisältörevisio

Tämä on hyväksytyn B-kokonaisuuden sisältösopimuksen normatiivinen omistaja.
Laskun identiteetti, virallinen numero ja sisältörevision opaque tunniste
ovat eri asioita. Uudelleenhyväksyntä säilyttää lasku-ID:n, numeron,
viitenumeron ja numerointisnapshotin; uusi revisio ei ole uusi lasku,
saatava tai listan toinen summa. `updatedAt` tai PDF-hash ei korvaa revisioavainta.
Maksu-, listaus-, credit-context- ja sent-group-lukijat näyttävät edelleen
yhden laskuidentiteetin nykytilan ilman revisioiden monistavaa liitosta.

Yksi validoitu sisältöolio julkaistaan nykyprojektioon ja muuttumattomaan
revisioon saman numerointi-/luonnos-/audit-`IMMEDIATE`-transaktion sisällä.
Master dataa ei haeta uudelleen revision kirjoittamista varten. Sisäinen
hyväksyntätulos palauttaa juuri sitoutuneen company/invoice/revision-avaimen
PDF-hookille; reapproval palauttaa alkuperäisen invoice-ID:n. HTTP:n
eksplisiittinen mapper säilyttää julkisen vastauksen ilman sisäistä avainta;
asiakas ei valitse revisiota pyynnössä.

`InvoiceContentRevisionReader.getCurrentRevision(scope)` ja
`getRevision(key)` lukevat pointerin, otsikon, rivit, ALV-erittelyn ja
hyvityslähteen samassa lukutransaktiossa. Puuttuva scoped-kohde palauttaa
`undefined`; rikkoutunut ei-null-viite tai sisältö aiheuttaa
`InvoiceContentRevisionIntegrityError`-virheen. Ei latest-fallbackia,
master-data-hakua, korjauskirjoitusta tai historian uudelleenlaskentaa.
`legacySnapshot/unavailable` palauttaa ALV-erittelyn nullina; se ei ole
käännetyn ALV:n tunnetusti tyhjä authoritative-erittely.

### Snapshotin täydellinen kenttäsopimus

`InvoiceTable` jakautuu identiteetteihin `id`, `company_id`, alla oleviin
**64 sisältökenttään** ja **11 pois jätettävään elävään kenttään**.
Kenttälista on eksplisiittinen, ei `SELECT *` tai API-olion serialisointi.
Persistence-kopio ja katalogin vertailu käyttävät samaa nimettyä luetteloa;
kenttäkattavuuden regressio vaaditaan skeeman laajentuessa.

```text
source_draft_id, invoice_kind, credited_invoice_id, invoice_number,
reference_number, reference_number_type, series_key, sequence_scope,
sequence_number, numbering_mode, customer_id,
customer_number_snapshot, customer_name_snapshot, customer_business_id_snapshot,
customer_type_snapshot, customer_email_snapshot, customer_phone_snapshot,
customer_street_address_snapshot, customer_postal_code_snapshot, customer_city_snapshot,
company_name_snapshot, company_business_id_snapshot, company_vat_number_snapshot,
company_street_address_snapshot, company_postal_code_snapshot, company_city_snapshot,
company_email_snapshot, company_phone_snapshot, company_website_snapshot,
company_iban_snapshot, company_bic_snapshot, company_bank_name_snapshot,
billing_recipient_customer_id, billing_recipient_customer_number_snapshot,
billing_recipient_name_snapshot, billing_recipient_business_id_snapshot,
billing_recipient_customer_type_snapshot, billing_recipient_email_snapshot,
billing_recipient_phone_snapshot, billing_recipient_street_address_snapshot,
billing_recipient_postal_code_snapshot, billing_recipient_city_snapshot,
invoice_date, due_date, payment_term_days, reminder_period_days,
late_payment_interest_basis_points, price_input_mode, subject, order_number, note,
delivery_address_text, refund_iban_snapshot, tax_treatment,
tax_treatment_label_snapshot, tax_legal_basis_snapshot, performance_date,
performance_period_start, performance_period_end, total_net_cents,
total_vat_cents, total_gross_cents, created_at, approved_at
```

Pois jätettävät elävät kentät:

```text
status, updated_at, cancelled_at, cancelled_by, cancellation_reason,
payment_state, paid_on, paid_amount_cents, payment_source,
payment_recorded_at, payment_recorded_by
```

Kaikki **18 InvoiceLineTable-kenttää** säilytetään, myös API:n ulkopuolinen
`created_at`; alkuperäinen `id` tallennetaan nimellä `line_id`:

```text
id, invoice_id, source_invoice_line_id, line_order, code, description,
quantity_hundredths, unit, unit_price_cents, vat_rate_basis_points,
discount_type, discount_value, base_cents, discount_cents,
net_cents, vat_cents, gross_cents, created_at
```

Nullit eivät muutu API:n tyhjiksi merkkijonoiksi. Uudelleenhyväksyntä säilyttää
alkuperäisen laskun `created_at`-ajan mutta julkaisee uuden hyväksyntäajan ja
rivit. Revision omat lisäkentät ovat `origin`, `vat_breakdown_state`,
`credited_revision_id`, `credited_invoice_number_snapshot` ja
`credited_invoice_date_snapshot` sekä revision/laskun erilliset identiteetit.
Riviin lisätään yritys-/revisiosidos ja nullable `source_revision_id`.
Hyvityksen lähdelasku, revisio, numero ja päivä ovat sama tarkistettu tuple;
lähderivillinen hyvitys viittaa sen revision riviin, vapaan rivin molemmat
lähdeviitteet ovat null. Sama line-ID voi esiintyä eri revisioissa.

Standardin net/gross-ryhmäpyöristys, hyvityksen kumulatiiviset allokoidut sentit
ja käännetyn ALV:n tyhjä erittely säilyvät eri sääntöinä. Hyväksyntä tallentaa
jo lasketun authoritative-erittelyn ja summat atomisesti; historian luku ei
laske niitä uudelleen eikä vaadi standardin riviverojen summaa uudeksi
kokonaissäännöksi. Hyvityksen tarkat laskentasäännöt omistaa
[hyvityssopimus](invoice-cancellation-and-credit-note-plan.md).
Vanhan sent-standardilaskun `legacySnapshot` voi olla hyvityksen lähde
nykyisin yritys-/standard-/sent- ja kapasiteettiehdoin. PDF-julkaisuun vaadittava
authoritative-alkuperä ei ole hyvityslähteen lisävaatimus. Legacy-lähde ei
todista vanhaa toimitussisältöä eikä anna uudelleenlähetyslupaa.
Hyvityslaskulle ei lisätä reopen/reapprove-polkua.

### Reopen ja vanhan sisällön siirtymä

Reopen tarkistaa tilan ja ratkaisemattomat toimitukset samassa
`IMMEDIATE`-transaktiossa, vapauttaa lähdeluonnoksen, poistaa vain
current-osoittimen ja kirjaa auditin. Revisiot, dokumenttimetatiedot,
PDF-tiedostot ja toimitustapahtumat säilyvät. Uudelleenhyväksyntä tarkistaa
unresolved-historian myös silloin, kun migroidulla laskulla ei ole currentia.
Onnistunut `smtpTest` sallii approved-standardin reopenin; `attempted` ja
`outcomeUnknown` estävät sen restartinkin jälkeen. Onnistunut
asiakaslähetys jättää laskun `sent`-tilaan, jota ei muokata samalla numerolla.
Peruutuksen erillistä sääntöä ei muuteta: [peruutus](invoice-cancellation-and-credit-note-plan.md)
ja reopen eivät ole sama operaatio.

Vanhan approved-laskun `InvoiceLegacyRevisionPromoter` on erillinen hallittu
siirtymä, ei jokaisen luvun fallback. Se vaatii saman yrityksen luotetun
`ActorContext`-kontekstin ja `sendInvoices`-oikeuden myös PDF-wrapperissa.
Tarkka vanha current-avain, approved-tila, SMTP-historian puuttuminen,
unresolved-estot, snapshotin ja nykyprojektion yhtäsuuruus sekä nykyiset
laskentasäännöt tarkistetaan samassa transaktiossa. Standardirivit validoidaan
nykyisillä laskureilla; hyvityksen allokoituja senttejä ei hinnoitella uudelleen.
Vasta sen jälkeen julkaistaan uusi `validatedLegacySnapshot` ja current atomisesti.
Toimitus käyttää palautettua täsmäavainta ja laskee viestin esitystiedot vasta
validoinnin jälkeen. Vanhaa revisiota, PDF:ää, summaa, numeroa, maksuja tai
tapahtumaa ei muuteta eikä lisätä hyväksyntä-/lähetysauditia.
Ristiriita ei korjaannu hiljaisesti: turvallinen virhe kulkee nykyiseen
HTTP/Diagnostics/tukipaketti/incident-ketjuun.

Tuntemattoman vanhan SMTP-moodin selvitysesto ja säilytetyn PDF:n lähetys
omistaa [sähköpostisopimus](email-delivery-and-secrets-plan.md#säilytetyn-pdfn-täsmävaltuutus).
[SQLite-julkaisusopimus](sqlite-invoice-approval-persistence-plan.md#nykyinen-revisiojulkaisu)
omistaa DDL:n ja migraation, [PDF-sopimus](invoice-print-data-foundation-plan.md#revision-pdf-julkaisu-ja-täsmäluku)
tavujen ja julkaisun rajan.
