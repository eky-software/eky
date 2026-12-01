# Yhden sisältötallennuksen läpikäynti

**Sisältötallennuksen malli hyväksytty 16.11.2026. Ei toteutusta.**
Hyväksyntä kattaa paikalliset pysyvät rivitunnisteet, koko sisältötyöversion
version tarkistavan tallennuksen, atomisen vähimmäiskuittauksen sekä
kadonneen vastauksen ja myöhemmän UI-syötteen erottamisen.
Myös [paikallisen API:n käyttötapausjako](local-api.md) on hyväksytty.
Tarkat reittinimet, pyyntöjen valinnaisten sisältökenttien esitystapa
ja SQLite-skeema ovat vielä avoimia.
[Kuittausten säilytys, selvityksen aikaraja ja paikalliset pyyntökoot](receipt-retention-and-limits.md)
on myös hyväksytty. [Paikalliset vastaukset ja tallennusvirheet](local-responses-and-save-errors.md)
on myös hyväksytty. Myös [sisältötallennuksen tarkat vastausrakenteet ja virhekoodit](local-response-contract.md)
sekä lisätietojen ja käsittelymerkinnän laajennus on hyväksytty.

Läpikäynti koskee jo vastaanotetun raportin paikallista muokkausta.
[Hyväksytyt neljä tietokokonaisuutta](local-data-and-module.md) säilyvät:
alkuperäinen, sisältötyöversio, toimiston lisätiedot ja käsittelytila.
Työntekijän alkuperäinen viesti pysyy muuttumattomana.
Tässä ei toteuteta pilvikuittausta, yleistä synkronointia tai muutoshistoriaa.

## Rivien tunnisteet

Tunnisteilla on eri tehtävät:

| Tunniste | Tehtävä |
| --- | --- |
| `reportId` | Saman raportin pysyvä identiteetti mobiilissa, pilvessä ja desktopissa. |
| `entryId` / `materialId` | Paikallisen työversion työ- tai tarvikerivin identiteetti. |
| `mutationId` | Yksi muuttumaton tallennuspyyntö ja sen mahdollinen uusinta. |
| `expectedRevision` / vastauksen `revision` | Luetun lähtöversion ja tallennetun sisältöversion tunnisteet. |

Paikalliset rivi- ja tallennusoperaatiotunnisteet luodaan
kryptografisella satunnaislähteellä UUIDv4-muotoon ilman uutta
tunnistekirjastoa. UI käyttää sille injektoitua tunnisteiden luontia;
domain ei tunne selaimen tai Electronin rajapintoja. Tarkka toteutus
ja tuetun runtimen testi sovitaan toteutuspalassa.

- Kun työversio on jo olemassa, avaus palauttaa tallennetut rivitunnisteet.
- Kun työversiota ei ole, Muokkaa muodostaa alkuperäisestä muokkauspohjan
  ja antaa sen riveille tunnisteet vain käyttöliittymän muokkaustilaan.
  Pelkkä avaus ei kirjoita kantaan tai luo työversiota.
- Uusi rivi saa tunnisteen kerran lisättäessä. Tunniste ei vaihdu
  kirjoittaessa, uudelleenrenderöinnissä, järjestettäessä tai saman
  tallennuspyynnön uusinnassa. Rivin kopiointi uudeksi riviksi saa uuden tunnisteen.
- Järjestys määräytyy taulukosta ja tallennuksen järjestyskentästä.
  Päivämäärä, teksti tai taulukon indeksi ei ole identiteetti.
- Tarvikerivi kuuluu yhteen kirjaukseen. Backend tarkistaa tunnisteiden
  muodon ja yksikäsitteisyyden sekä lapsisuhteet koko pyynnöstä.
  Tallennus kohdistaa kaikki rivit vain kyseiseen raporttiin ja luotettuun
  yrityskontekstiin; pelkkä rivitunniste ei valitse tai siirrä toisen
  raportin tietuetta. Tarkat yhdistelmäavaimet päätetään skeemassa.

Nykyinen mobiilin JSON ei sisällä näitä paikallisia rivitunnisteita.
Alkuperäiseen ei lisätä niitä jälkikäteen. Tulevat raporttitason kuvat
liittyvät edelleen pysyvään `reportId`:hen; mahdollinen rivikohtainen
liite tarvitsee myöhemmin oman sopimuksensa.

Ensimmäisen tallennuksen no-op-vertailu vertaa muokattavia sisältökenttiä
alkuperäisestä johdettuun pohjaan ja jättää juuri luodut paikalliset
rivitunnisteet pois tästä vertailusta. Pelkät uudet tunnisteet eivät luo
työversiota. Kun työversio on olemassa, rivitunnisteet ja järjestys
kuuluvat sen rakenteeseen eikä niitä vaihdeta sisällön pysyessä samana.

## Esimerkki ja tallennuspyyntö

Toimisto korjaa [kolmen päivän kylppäriraportin](cloud-relay.md#json-esimerkki-monipäiväisestä-raportista) vedeneristyspäivän työajan 8 tunnista 7,25 tuntiin. Ensimmäisen sisältötallennuksen lähtörevisio on `null`. Raporttitunniste säilyy samana.

Ehdotettu paikallinen reitti on
`PUT /work-reports/2b6eaa52-7b44-4ee1-9af9-1dbdbce5ac1d/working-copy`.
Pyyntö sisältää koko muokattavan sisällön, myös muut ennallaan olevat
kirjaukset ja tarvikkeet, jos niitä on. Tämä ei ole osittainen kenttäpäivitys.

```json
{
  "mutationId": "8088bc47-beb6-43f5-a11f-58277e349670",
  "expectedRevision": null,
  "content": {
    "title": "Kylppärityö Esimerkkikuja 12 A 1",
    "site": {
      "name": "Asunto A 1, kylpyhuone",
      "address": "Esimerkkikuja 12 A 1",
      "organizationName": "Asunto Oy Mallipiha"
    },
    "entries": [
      {
        "entryId": "66998955-8f55-4af2-b9c6-909d21ed6313",
        "workDate": "2026-01-12",
        "description": "Pohjatyöt ja lattian tasoitus",
        "workHoursHundredths": 400,
        "materials": [
          { "materialId": "2347c1c1-e388-4438-86ec-510d01aed1c1", "name": "Tasoitelaasti", "quantityHundredths": 500, "unit": "kg" },
          { "materialId": "c1724fb0-0b32-476e-8a3c-530dcd34e058", "name": "Suojamuovi", "quantityHundredths": 300, "unit": "m" }
        ]
      },
      {
        "entryId": "72511390-51cf-4730-abed-9333ad338294",
        "workDate": "2026-01-13",
        "description": "Vedeneristys",
        "workHoursHundredths": 725,
        "materials": [
          { "materialId": "82b9212e-e914-487c-b913-746da5f91ba5", "name": "Vedeneriste", "quantityHundredths": 450, "unit": "l" },
          { "materialId": "68a17b34-306d-475c-b847-97a44ee91166", "name": "Suojamuovi", "quantityHundredths": 200, "unit": "m" }
        ]
      },
      {
        "entryId": "ab83921e-ad1f-41e6-9c1d-e48130444faa",
        "workDate": "2026-01-14",
        "description": "Laatoitus",
        "workHoursHundredths": 800,
        "materials": [
          { "materialId": "c941de1e-561f-42b7-ad39-a8b26dd101ae", "name": "Kiinnityslaasti", "quantityHundredths": 1000, "unit": "kg" }
        ]
      }
    ]
  }
}
```

Työversion työaika on 4 + 7,25 + 8 eli 19,25 h. Alkuperäisessä on edelleen 20 h. Kaikki viisi tarvikeriviä säilyvät, myös toisena päivänä kirjattu 4,5 l vedeneristettä. `officeMessage`, `officeNotes`,
käsittelytila, lähdetiedot ja yritys tai toimija eivät kuulu tähän
kirjoitettavaan sisältöön. Backend hylkää kielletyt kentät.
Yritys ja toimija vahvistetaan nykyisestä luotetusta kontekstista.

Poistettu rivi puuttuu seuraavasta kokonaisesta sisältöpyynnöstä.
Poisto tulee pysyväksi vain hyväksytyn tallennuksen transaktiossa,
eikä se poista alkuperäistä. Keskeneräistä tai virheellistä riviä ei
hiljaisesti pudoteta pyynnöstä tallennuksen onnistumiseksi.
Sovella [työversion tallennusehtoja](module-and-desktop.md#työversion-tallennusehdot)
ja [hyväksyttyjä rajoja](validation-and-limits.md).

Kun tallennus lähtee, UI jäädyttää juuri tämän pyynnön sisällön,
rivitunnisteet, lähtörevision ja `mutationId`:n. Samaan aikaan kirjoitettu
uusi syöte jää odottamaan omana uusimpana muokkaustilanaan.
Vain yksi sisältötallennus on kerrallaan ratkaisematta.
Sen selvittyä seuraava muuttunut sisältö saa uuden `mutationId`:n
ja vahvistetun lähtörevision. Virheellisen välisyötteen aikana
viimeisin kelvollinen pysyvä tieto säilyy.

## Backendin käsittely ja kuittaus

Hyväksytty käsittelymalli:

1. Tarkista transportin luottamusraja, ajantasainen toimija, yritys ja
   oikeus. Validoi rajattu JSON, tunnisteet, kentät ja sisältösäännöt.
   Vahvista työtilan elinkaarisidonta ennen kirjoitusta. Omistavan runtimen
   kirjoitusvaraus pysyy voimassa koko transaktion ja commit-tuloksen
   selvityksen ajan. Sulku, työtilan vaihto tai palautus estää uudet
   kirjoitukset ja odottaa tai hallitusti päättää tämän operaation ennen
   kannan vaihtoa. Pelkkä aiempi valtuuden tarkistus ei riitä.
2. Aloita lyhyt SQLite-transaktio Work Reportsin omistaman portin kautta.
   Tarkista saman operaation mahdollinen onnistumiskuittaus ennen
   lähtörevision vertaamista. Jos sama valtuutettu operaatio ja sama
   pyyntö on jo käsitelty, palauta sen aikaisempi tulos kirjoittamatta uudelleen.
   Sama tunniste eri pyynnöllä hylätään.
3. Uudessa operaatiossa vertaa `expectedRevision`:ia nykyiseen työversioon.
   Vanhentunut lähtöversio ei saa korvata uudempaa tietoa edes silloin,
   kun osa kentistä näyttää samoilta. Säilytä käyttäjän syöte ristiriidan selvitykseen.
4. Jos sisältö muuttuu, tallenna työversio, rivit ja järjestys, tuore
   revisio, sovittu business-audit sekä operaation vähimmäiskuittaus
   samassa transaktiossa. Tarkka repository-portti omistaa tämän atomisuuden.
   Jos sisältö on ennallaan, kirjaa vain operaation kuittaus:
   ei uutta työversiota, business-revisiota tai muutos-auditia.
5. Lähetä onnistumiskuittaus vasta vahvistetun commitin jälkeen.
   Audit- tai kuittaustallennuksen virhe peruu transaktion.
   Teknisen lokin virhe ei peru onnistunutta tallennusta.

Kuittauksen JSON-ehdotus:

```json
{
  "reportId": "2b6eaa52-7b44-4ee1-9af9-1dbdbce5ac1d",
  "mutationId": "8088bc47-beb6-43f5-a11f-58277e349670",
  "section": "workingCopy",
  "outcome": "changed",
  "revision": "d5615da8-0baa-48f2-bdf7-d4c4b97df281"
}
```

No-op palauttaa `outcome: "unchanged"` ja nykyisen revision, joka voi
olla `null`, jos työversiota ei ole. Backend ei tässä mallissa
anna riveille uusia tunnisteita, joten erillistä väliaikaisten ja
pysyvien tunnisteiden muunnosta ei tarvita.

UI kohdistaa vastauksen työtilaan, raporttiin, sisältöosaan ja
lähetettyyn operaatioon. Kuittaus vahvistaa lähetetyn tilan tallennuksen;
se ei ylikirjoita myöhempää syötettä. **Tallennettu** näytetään vasta,
kun viimeisin syöte vastaa vahvistettua tilaa eikä uutta tallennettavaa
muutosta ole odottamassa. Muiden tietokokonaisuuksien mahdolliset
keskeneräiset tallennukset huomioidaan näkymän yhteisessä palautteessa.

## Kadonnut vastaus

Aikakatkaisu voi tarkoittaa sekä tekemätöntä että onnistunutta
kirjoitusta. UI näyttää esimerkiksi **Tallennuksen tulosta selvitetään**
ja käyttää saman `mutationId`:n valtuutettua tuloskyselyä.
Se ei lähetä muuttunutta sisältöä vanhalla tunnisteella tai oleta
uuden tunnisteen tekevän uusinnasta turvallista.

| Havainto | Menettely |
| --- | --- |
| Operaatio on yhä käynnissä samassa voimassa olevassa elinkaaressa. | Odota ja kysy tilaa rajatusti. Älä käynnistä kilpailevaa sisältötallennusta. |
| Onnistumiskuittaus löytyy. | Lue nykyinen sisältö ja revisio. Jos revisio vastaa kuittausta, vahvista lähetetty tila; säilytä myöhempi syöte ja jatka tarvittaessa uudella operaatiolla. |
| Kuittaus löytyy, mutta nykyinen revisio on eri. | Vanha tallennus onnistui, mutta toinen muutos tai palautus on muuttanut nykytilaa. Säilytä syöte ja näytä ristiriita; älä vaihda lähtörevisiota automaattisesti. |
| Kuittausta ei löydy eikä käynnissäoloa pystytä todistamaan. | Tulos on tuntematon. Lue nykytila ja säilytä käyttäjän syöte. Pelkkä puuttuva kuittaus ei tarkoita, ettei kirjoitusta tehty. |
| Tilakyselykin epäonnistuu. | Jätä epäselvä tila näkyväksi ja tarjoa tuloksen tarkistamista uudelleen. Älä ilmoita tallennetuksi tai nollaa syötettä. |

Jos epäselvästä operaatiosta ei jää näyttöä, nykytilaa verrataan juuri
sen jäädytettyyn pyyntöön. Vastaavuudesta voidaan todeta pyydetyn sisällön
olevan nyt tallessa; vertailu ei vaihdu myöhempään elävään UI-syötteeseen.
Olemassa olevan työversion vertailu sisältää rivitunnisteet ja järjestyksen.
Jos kyse on ensimmäisestä tallennuksesta ja työversiota ei edelleenkään
ole, vertaa alkuperäisestä johdettuun pohjaan samalla no-op-säännöllä:
muokkaustilan uudet paikalliset rivitunnisteet jätetään vertailusta pois.
Muuten alkuperäisen puuttuvat rivitunnisteet tekisivät samasta sisällöstä
virheellisen ristiriidan. Tästä vertailusta ei päätellä vanhan operaation
tekijää tai audit-tapahtumaa. Jos sisältö eroaa, käyttäjälle näytetään
ristiriita; ohjelma ei tee automaattista yhdistelyä tai ylikirjoitusta.

Nykytilan sisältövertailu ei yksin vapauta ratkaisemattoman operaation
poistumissuojaa. Ennen uutta sisältötallennusta, hylkäystä tai poistumista
vanha komento on ratkaistava tai sen myöhempi kirjoittaminen estettävä
luotettavasti. Pelkkä tieto siitä, ettei operaatio näy tilakyselyssä,
ei ole tällainen este. Esimerkiksi jos kannassa on A, viivästynyt pyyntö
sisältää B ja käyttäjä on jo palannut tekstin A muotoon, kannan ja
ruudun yhtäläisyys ei kuittaa tallennusta: B voisi vielä kirjoittua.
Tarkka ratkaisu sidotaan revision atomiseen tarkistukseen ja omistavan
runtimen operaation elinkaarivaraukseen ennen toteutusta.

Saman jäädytetyn pyynnön uusinta saa käyttää samaa `mutationId`:tä
vain vielä voimassa olevan elinkaari- ja uusintasopimuksen sisällä.
Transaktion kuittauksen tarkistus ja yksikäsitteisyys estävät kahta
samanaikaista uusintaa tekemästä muutosta kahdesti. Vanhaan revisioon
sidottu tuntematon pyyntö ei saa ohittaa revision tarkistusta.
Tarkka uusintaikkuna päätetään yhdessä kuittauksen säilytyksen kanssa;
tässä ei luvata rajatonta tai palautuksen yli jatkuvaa uusintaa.

Työtilan vaihto, palautus ja runtimen uudelleenkäynnistys katkaisevat
vanhojen ajastimien ja kirjoituspyyntöjen valtuuden. Uusi avaus lukee
nykytilan; historiallinen kuittaus ei käynnistä vanhaa pyyntöä uudelleen.
Käyttöliittymän muistissa ollut tallentamaton syöte ei tässä mallissa
ole levyltä palautettava luonnos. Sovelluksen hallittu poistuminen
noudattaa [Takaisin- ja hylkäyssopimusta](module-and-desktop.md#automaattitallennus-ja-poistuminen).

## Kuittaustiedon rajattu pysyvyys

Malli säilyttää Work Reportsin omistaman pienen paikallisen onnistumiskuittauksen,
ei koko pyynnön tekstikopio eikä täysi muokkaushistoria. Sen vähimmäistiedot
ovat yritys, raportti, tietokokonaisuus, `mutationId`, valtuutetun toimijan
sidonta, vertailusopimuksen versio ja pyynnön vertailutiiviste sekä
lähtörevisio, tulos, tulosrevisio ja kirjausaika. Salaisia session- tai
pilvitokeneita ei tallenneta kuittaukseen.

Pyynnön vastaavuus kattaa reitin kohteen, tietokokonaisuuden,
lähtörevision ja kaikki kirjoitettavat kentät, rivitunnisteet ja
taulukoiden järjestyksen. JSON-avainten järjestys ja kuljetuksen
välilyönnit eivät muuta merkitystä. Tekstin sisältöä, tyhjää ja puuttuvaa
arvoa tai taulukoita ei normalisoida hiljaisesti samoiksi. Tiiviste ei
ole todiste käyttäjän identiteetistä; käyttöoikeus tarkistetaan erikseen.
Kanonisointi, SHA-256 ja vertailuversio on hyväksytty
[kohdan 4 sopimuksessa](desktop-storage-and-recovery.md#paikallisen-kuittauksen-vertailu-ja-kapasiteetti).
Niiden vastaavuus lukitaan testiesimerkeillä toteutuksessa.

Kuittaus kuuluu samaan työtilan SQLite-snapshotiin kuin raportoitu
muutos. Restore validoi kuittauksen rakenteen, yritys- ja raporttiviitteet
sekä tuetun formaatin; vanha tulosrevisio saa erota nykyisestä, koska
myöhempi tallennus on mahdollinen. Kuittaus ei sisällä vanhaa raporttiversiota
eikä palautus saa käsitellä sitä kirjoitusjonona.
Raportin nykyinen sisältö pysyy nykytilan auktoritatiivisena lähteenä.

[Kuittausten säilytys- ja selvitysaikarajat](receipt-retention-and-limits.md)
on hyväksytty erikseen. Vanhan tai puuttuvan kuittauksen [tulosvastaukset](local-response-contract.md#tallennustuloksen-lukuvastaus)
on hyväksytty. Siivouksen tekninen kytkentä täsmennetään ennen toteutusta.
Kapasiteettikaton, backup-yhteensopivuuden ja restore-validatorin suunnitelma
on hyväksytty kohdassa 4; niiden toteutus ja näyttö ovat vielä tekemättä. Auditille sovittu säilytys ei automaattisesti ole
kuittausten säilytys. Teknisiin lokeihin, tukipakettiin tai Diagnosticsiin
ei kopioida kuittauksen business-tunnisteita tai sisältötiivistettä.

## Sovitus EKYn arkkitehtuuriin ja tuleva näyttö

Tämä on Work Reportsin yksi käyttötapaus. React-feature hallitsee
syötettä ja tallennuspalautetta, API-client validoi siirtosopimuksen,
backendin application tarkistaa oikeuden ja ohjaa käyttötapausta,
domain määrittää sisältösäännöt ja SQLite-adapteri toteuttaa atomisen
tallennusportin. Composition yhdistää portit ja adapterit. Domainiin
ei tuoda Electronia, Firebasea tai SQL:ää eikä UI kirjoita kantaan.

Nykyinen business-kuljetus on React → API-client → `eky://app` →
Electron mainin rajattu proxy → loopback-backend.
[Lähdekoodihavainnot ja kuljetuksen avoimet rajat](local-api.md#vastuu-ja-nykyinen-kuljetus)
säilyvät. Tämä malli ei tarvitse uutta yleistä tallennusmoottoria.
Toisen moduulin repositorya tai tauluja ei kutsuta suoraan.
Tuleva laskutusliitos käyttää [julkista lukusopimusta ja laskun omaa snapshotia](local-data-and-module.md#myöhempi-laskuluonnos).

Sovita toteutus [moduulin tarkistuslistaan](../new-module-implementation-checklist.md),
[turvallisuusohjeeseen](../security-principles.md) ja
[laatu- ja testaussuunnitelmaan](quality-and-testing.md).
Tulevat testit todistavat vähintään:

- rivitunnisteet ensiluonnissa, uudelleenavauksessa, järjestyksen muutoksessa ja uusinnassa
- ensimmäinen no-op ilman työversion syntyä sekä oikea sisältömuutos
- atominen rollback rivin, auditin tai kuittauksen kirjoitusvirheessä
- commit ennen vastauksen katoamista sekä katkos ennen committia
- saman operaation rinnakkaiset uusinnat ja sama tunniste eri pyynnöllä
- vanhentunut revisio, eri osien riippumattomuus ja vanha vastaus uuden UI-syötteen aikana
- kadonnut kuittaus, tuntematon tulos, myöhempi muutos ja palautettu vanha backup
- yritys-, toimija- ja työtilarajan esto sekä alkuperäisen muuttumattomuus
- hyväksytty enimmäissisältö rivitunnisteineen koko paikallisen kuljetuksen läpi
- synteettinen paketoitu Windowsin backup → inspect → restore → restart → compare.

Paikallisen pyyntökuoren [kokorajat](receipt-retention-and-limits.md#paikallisten-pyyntöjen-kokorajat)
sekä [paikalliset vastausrajat ja tallennusvirheiden käsittely](local-responses-and-save-errors.md)
on hyväksytty. Myös [sisältötallennuksen tarkat vastausrakenteet ja virhekoodit](local-response-contract.md)
on hyväksytty. Tyhjien ja puuttuvien sisältökenttien tarkka esitys, permission-nimet,
kuittauksen SQLite-skeema ja siivouksen tekninen kytkentä sekä aktiivisten
operaatioiden runtime-kytkentä ovat vielä avoimia. Niitä ei päätetä tämän
esimerkin sivuvaikutuksena. Suunnitelman arkkitehtuurivastaavuus
ei ole toteutetun koodin, tietoturvan tai palautuspolun ajotodistus.
