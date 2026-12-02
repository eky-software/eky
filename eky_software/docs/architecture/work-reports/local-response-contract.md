# Paikallisen tallennuksen vastausrakenteet ja virhekoodit

**Kolmen paikallisen tallennuksen vastausrakenteet ja virhekoodit hyväksytty 16.11.2026. Ei toteutusta.**
Hyväksyntä kattaa sisältötyöversion, Toimiston lisätietojen ja käsittelymerkinnän
kuittaukset, tuloskyselyn, julkisen virhekuoren sekä nimetyt kenttä-, julkiset
ja tekniset koodit. Lisätietojen ja käsittelymerkinnän tarkennus on nyt hyväksytty.
[Vastauskoot ja tallennusvirheiden käsittely](local-responses-and-save-errors.md)
sekä [sisältötallennuksen malli](content-save.md) säilyvät.
[Lisätieto- ja käsittelymerkintäosio](#lisätietojen-ja-käsittelymerkinnän-vastaukset)
tarkentaa yhteistä kuittausmallia. [Listan ja avauksen vastausrakenteet](local-read-contract.md)
ja alkuperäisen erillinen katselu on hyväksytty.
Myös [listapyynnöt](local-list-query.md) sekä
[PDF:n käyttöpolku ja toteutuslinja](pdf-and-print.md) on hyväksytty.
Myös [PDF:n tarkat HTTP-/IPC-sopimukset ja resurssirajat](pdf-preview-contract.md)
on hyväksytty kohdassa 6; toteutusnäyttö on vielä tekemättä.
Myös [pilvihaun tarkat paikalliset vastaukset ja virhekoodit](local-fetch-contract.md)
on hyväksytty 17.11.2026.
Koodien ajonaikainen kytkentä viimeistellään ennen toteutusta.

## Sopimuksen omistajuus

EKYn [yhteinen virheenkäsittelyohje](../error-handling-principles.md)
omistaa virheketjun. Tämä dokumentti määrittää vain Work Reportsin
käyttötapauskohtaiset tiedot ja tarkistukset; yhteistä ilmoitus- tai
lokitusjärjestelmää ei suunnitella uudelleen jokaisessa palassa.

Work Reportsin HTTP-adapteri omistaa vastauksen siirtomuodon,
API-client sen suljetun lukijan ja web-feature suomenkielisen esityksen.
Domain ja application omistavat merkitykselliset virhetilanteet; ne
eivät tunne HTTP-statusta, Reactia tai suomenkielistä käyttäjätekstiä.

Tämä on paikallisen API:n ensimmäisen version sisältötallennuksen vastaussopimus.
Kuoreen ei lisätä erillistä `schemaVersion`-kenttää: backend ja
API-client toimitetaan saman desktop-version osina ja niiden sopimus
testataan yhdessä. Alkuperäisen mobiiliraportin oma `schemaVersion`
säilyy erillisenä. Vanhan tietokannan ja alkuperäisen raportin lukeminen
ratkaistaan tallennetun tiedon versioinnissa, ei arvaamalla API-vastausta.
Mahdollinen erillinen client-/backend-jakelu vaatii uuden yhteensopivuuspäätöksen.

Kaikki alla nimetyt kentät ovat pakollisia, ellei niitä merkitä
valinnaisiksi. Tuntematon kenttä, väärä tyyppi tai ristiriitainen
kenttäyhdistelmä hylätään clientissä. UUID:t validoidaan hyväksytyn
tunnistesopimuksen mukaan; esimerkit ovat synteettisiä.
Yritys, toimija ja aktiivinen työtila vahvistetaan backendin kontekstista,
eivät tästä JSONista. UI sitoo vastauksen lisäksi omaan lähetyshetken
työtilaansa ja jäädytettyyn pyyntöön.

## Sisältötallennuksen onnistumiskuittaus

Vahvistettu muuttunut tallennus ja muuttumaton no-op palauttavat HTTP 200.
Koko JSON-vastauksen raja on hyväksytty 4 KiB.
Vastaus sisältää täsmälleen nämä viisi kenttää:

| Kenttä | Tyyppi ja merkitys |
| --- | --- |
| `reportId` | Raportin pysyvä UUID; sama kuin pyydetty raportti. |
| `mutationId` | Jäädytetyn tallennusyrityksen UUID; sama kuin pyynnössä. |
| `section` | Tässä sopimuksessa vain `workingCopy`. |
| `outcome` | `changed` tai `unchanged`. |
| `revision` | Tallennuskerran tulosrevision UUID. `null` sallitaan vain `unchanged`-tuloksessa, kun työversiota ei syntynyt. |

```json
{
  "reportId": "2b6eaa52-7b44-4ee1-9af9-1dbdbce5ac1d",
  "mutationId": "8088bc47-beb6-43f5-a11f-58277e349670",
  "section": "workingCopy",
  "outcome": "changed",
  "revision": "d5615da8-0baa-48f2-bdf7-d4c4b97df281"
}
```

Kuittaus ei palauta raporttitekstejä, rivejä, pyynnön tiivistettä,
toimijaa tai SQL-tietoja. Sen onnistuminen tarkoittaa hyväksytyn
atomisen muutoksen ja kuittauksen vahvistettua committia.
Saman operaation uusintahavainto palauttaa alkuperäisen kuittauksen;
se ei vaihda `revision`-arvoa nykyhetken versioksi.
Kuittauksen revisio on vertailtava tunniste, ei järjestettävä aikaleima.

Väärä tunniste, `changed + null`, väärä sisältöosa tai muu
sopimusvirhe ei ole onnistumiskuittaus. Jo lähetetyn kirjoituksen tulos
siirtyy silloin selvitykseen. Uudempi UI-syöte ei muutu tallennetuksi
vanhan kuittauksen perusteella.

## Tallennustuloksen lukuvastaus

Ehdotettu `GET /work-reports/:reportId/save-results/:mutationId`
käyttää samaa 4 KiB:n kokonaisrajaa. Onnistunut lukukysely palauttaa
HTTP 200 ja seuraavan suljetun vaihtoehtorakenteen:

| `status` | Muut kentät | Tulkinta |
| --- | --- | --- |
| `committed` | `reportId`, `mutationId`, `receipt` | Varmennettu onnistumiskuittaus löytyi. `receipt` on yllä määritelty kokonainen kuittaus samoilla tunnisteilla. |
| `running` | `reportId`, `mutationId` | Omistava runtime pystyy osoittamaan tämän operaation olevan vielä käynnissä. Ei `receipt`-kenttää. |
| `unknown` | `reportId`, `mutationId` | Luetusta tilasta ei voida vahvistaa onnistumista tai käynnissäoloa. Ei `receipt`-kenttää. |

```json
{
  "reportId": "2b6eaa52-7b44-4ee1-9af9-1dbdbce5ac1d",
  "mutationId": "8088bc47-beb6-43f5-a11f-58277e349670",
  "status": "unknown"
}
```

`unknown` ei tarkoita hylättyä, peruuntunutta tai varmasti tekemätöntä.
Se ei oikeuta kirjoituksen uusintaa, tunnisteen vaihtoa tai poistumissuojan
purkua. Vastauksen tunnisteet kohdistavat kyselyn, eivät todista aiemman
pyynnön saapumista. Kuittauksen puuttumisesta ei päätellä sen vanhenemista.
Tähän sopimukseen ei lisätä `notSaved`-, `cancelled`- tai
`expired`-tilaa ilman vastaavaa todistetta.

Tietokannan lukuhäiriö palautetaan HTTP-virheenä, ei onnistuneena
`unknown`-vastauksena. Puuttuva tai vieraan yrityksen raportti käyttää
samaa turvallista 404-vastausta. Kuittauksen luku noudattaa lisäksi
hyväksyttyä toimija- ja operaatiosidontaa; se ei avaa muiden toimijoiden
tallennushistoriaa.

`committed`-tuloksen jälkeen luetaan nykyinen sisältö ja revisio
[hyväksytyllä tavalla](content-save.md#kadonnut-vastaus).
Myöhempi muutos tai palautus ei saa muuttua vanhan kuittauksen avulla
nykytilan onnistumiseksi. Kahden minuutin rajattu GET-selvitys säilyy.
Tilakyselyn virhe ei käynnistä PUT-uusintaa.
[Kohdassa 5 hyväksytty sulkusopimus](desktop-views-and-lifecycle.md#myöhäisen-tallennuspyynnön-sulkeminen)
nimeää erillisen kontrollin myöhäisen kirjoituksen estoon. Tämä hyväksytty
GET-DTO säilyy eikä yksin todista sulkua.

## Julkinen virhevastaus

Säilytetään EKYn `error: string` -fallback. Work Reportsin tunnettu
virhe täydentää sitä `code`-kentällä; ei yleistä uutta virhepakettia.

| Kenttä | Hyväksytty sisältötallennuksen sopimus |
| --- | --- |
| `error` | Kiinteä turvallinen fallback-teksti, enintään 160 ASCII-merkkiä; ei syötteestä muodostettua tekstiä. UI ei esitä sitä sellaisenaan. |
| `code` | Alla olevan taulukon suljettu `WR_…`-koodi, enintään 64 ASCII-merkkiä. |
| `context` | Valinnainen objekti: validoidut `reportId`, `mutationId` ja `section: "workingCopy"`. Mukana vasta, kun pyyntö on tunnistettu ja valtuutettu. |
| `fieldErrors` | Vain `WR_VALIDATION_FAILED`-vastauksessa, pakollinen 1–20 kuvaajan taulukko. |
| `fieldErrorsTruncated` | Vain `WR_VALIDATION_FAILED`-vastauksessa, pakollinen boolean. Tosi, jos kaikkia virheitä ei mahdu kuvaajiin. |

Muut virhekoodit eivät sisällä kenttävirhelistaa. Ennen JSONin tai
tunnisteiden validointia syntyvä virhe ei kaiuta tarkistamatonta tunnistetta.
Myöskään ennen käyttöoikeus- ja yritysrajan tarkistusta ei palauteta
raporttikohtaisia kenttävirheitä. Puuttuvan/vieraan raportin 404 sekä
oikeuden eston vastaus eivät sisällä `context`-kenttää.

Erillisessä virhetapauksessa samaan vedeneristysriviin annetaan rajan ylittävä tuntimäärä. Tällä hylättävällä pyynnöllä on oma operaatiotunniste.

```json
{
  "error": "Work report validation failed.",
  "code": "WR_VALIDATION_FAILED",
  "context": {
    "reportId": "2b6eaa52-7b44-4ee1-9af9-1dbdbce5ac1d",
    "mutationId": "4a4a59b8-7519-4a95-a312-b8ab19450a53",
    "section": "workingCopy"
  },
  "fieldErrors": [
    {
      "field": "entry.workHoursHundredths",
      "code": "OUT_OF_RANGE",
      "entryId": "72511390-51cf-4730-abed-9333ad338294"
    }
  ],
  "fieldErrorsTruncated": false
}
```

Kuvaaja sisältää `field`- ja `code`-avaimet sekä vain kyseisen kentän
tarvitsemat validoidut rivitunnisteet. `entry.*` tarvitsee `entryId`:n;
`material.*` tarvitsee sekä `entryId`:n että siihen kuuluvan `materialId`:n.
Muilla kentillä rivitunnisteita ei ole. Client vertaa viitteitä kyseisen
jäädytetyn pyynnön riveihin, ei käyttöliittymän nykyisiin indekseihin.
Virheelliset, toistuvat tai väärään hierarkiaan kuuluvat tunnisteet
kohdistetaan `entries`- tai `form`-tasolle ilman epäluotettavia tunnisteita.

Suljettu kenttäsanasto on `form`, `title`, `site`, `site.name`,
`site.address`, `site.organizationName`, `entries`,
`entry.workDate`, `entry.description`, `entry.workHoursHundredths`,
`entry.materials`, `material.name`, `material.quantityHundredths`
ja `material.unit`. `site` kohdistaa säännön ”nimi tai osoite”.
Ei vapaita JSON-polkuja, taulukkoindeksejä eikä syötettyjä arvoja.

Hyväksytyt sisältötallennuksen kenttäkoodit: `REQUIRED`, `INVALID_TYPE`, `TOO_LONG`,
`INVALID_DATE`, `OUT_OF_RANGE`, `INVALID_PRECISION`, `INVALID_UNIT`,
`TOO_MANY_ROWS`, `INVALID_ROW_ID`, `DUPLICATE_ROW_ID`,
`ROW_OWNERSHIP_INVALID` ja `UNEXPECTED_FIELD`.
Sallitut kenttä–koodi-yhdistelmät lukitaan validaattorin sopimustapauksiin;
esimerkiksi `INVALID_PRECISION` koskee vain sadasosien kokonaislukua.
Mobiilin pilkku/piste-syöte ei muuta paikallista JSON-lukua merkkijonoksi.
Kuvaajan 256 tavun ja virhekuoren 2 KiB:n rajat säilyvät.
Enintään 20 virheen palautus ei rajoita koko pyynnön validointia.

## HTTP-statukset ja virhekoodit

Nimet on hyväksytty sisältötallennuksen sopimukseen. Niitä ei vielä ole toteutettu.

| Tilanne | HTTP | Hyväksytty julkinen koodi |
| --- | ---: | --- |
| Kelvoton JSON, pyyntökuori tai pakollinen tekninen tunniste | 400 | `WR_INVALID_REQUEST` |
| Sisältö ei täytä kenttä- tai rivisääntöjä | 400 | `WR_VALIDATION_FAILED` |
| Koko pyyntö ylittää sovitun tavurajan | 413 | `WR_REQUEST_TOO_LARGE` |
| Oikeus puuttuu | 403 | `WR_FORBIDDEN` |
| Raportti puuttuu tai kuuluu toiseen yritykseen | 404 | `WR_NOT_FOUND` |
| Lähtörevisio on vanhentunut | 409 | `WR_REVISION_CONFLICT` |
| Mainin vahvistama näkymäkonteksti vaihtui | 409 | `WR_CONTEXT_CHANGED`; kohdan 5 Work Reports -transport-esiehto, ei todiste aiemman PUTin tuloksesta. |
| Sama operaatiotunniste on sidottu eri pyyntöön | 409 | `WR_MUTATION_CONFLICT` |
| Runtime torjui uuden kirjoituksen varmasti ennen aloitusta | 503 | `WR_WRITE_UNAVAILABLE` |
| Varmennettu levytilapula ja vahvistettu rollback | 503 | `WR_STORAGE_FULL` |
| Muu tallennusvirhe ja vahvistettu rollback | 500 | `WR_SAVE_FAILED` |
| Commitin lopputulosta ei pystytä vahvistamaan | 500 | `WR_SAVE_OUTCOME_UNKNOWN` |

API-client tarkistaa myös status–koodi-yhdistelmän. Väärä yhdistelmä
on sopimusvirhe, ei lupa näyttää onnistumista tai käynnistää uusintaa.
Koodi ei yksin todista saman operaation aikaisempien epäselvien
pyyntöjen lopputulosta. `WR_SAVE_FAILED` ja `WR_STORAGE_FULL` sallitaan
vain, kun kyseisen käsittelyn rollback on vahvistettu.
Muuten tallennus pysyy epäselvänä, vaikka tekninen syy olisi tiedossa.

Yhteinen session-raja, main-proxy tai odottamattoman virheen käsittelijä
voi palauttaa nykyisen turvallisen `{ error: string }`-vastauksen.
Niiden ei tarvitse teeskennellä Work Reportsin virhettä. Paikallinen
401 tarkoittaa paikallisen istunnon selvitystä, ei automaattisesti
Firebase-kirjautumista. Yleinen 5xx, katkos, liian suuri vastaus,
kelvoton JSON tai tuntematon koodi käsitellään lähetysvaiheen mukaan:
kirjoituksen jälkeen tulos on epäselvä; tavallinen GET epäonnistuu.
Client ei päättele koodia englanninkielisestä fallback-tekstistä.

## Tekninen syy, käyttäjäviesti ja testinäyttö

[Todennettu nykyinen rakenne ja testivaatimus](quality-and-testing.md#tekniset-koodit-ja-käyttäjäviestit)
omistaa yhteisen ketjun. Käyttäjälle näytetään
[hyväksytty suomenkielinen palaute](local-responses-and-save-errors.md#käyttäjälle-näkyvät-tallennusvirheet)
nykyisessä i18n- ja MessageBanner-rakenteessa.
Työraportin oma suljettu virhelukija ja teksti-/toimintokartta ovat uutta työtä.

| Havaittu syy | Hyväksytty turvallinen tekninen koodi | Julkinen tulkinta |
| --- | --- | --- |
| Business-auditin kirjoitus epäonnistui ja transaktio peruttiin | `WR_SAVE_AUDIT_WRITE_FAILED` | `WR_SAVE_FAILED`; syöte säilyy. |
| Atomisen kuittauksen kirjoitus epäonnistui ja transaktio peruttiin | `WR_SAVE_RECEIPT_WRITE_FAILED` | `WR_SAVE_FAILED`; syöte säilyy. |
| Commitin tila jäi epäselväksi | `WR_SAVE_COMMIT_UNKNOWN` | `WR_SAVE_OUTCOME_UNKNOWN`; vain tuloksen lukuselvitys. |
| Client sai kelvottoman kuittausrakenteen | `WR_CLIENT_RESPONSE_INVALID` | Ei teeskenneltyä backend-koodia; tuloksen lukuselvitys. |
| Client keskeytti ylisuuren kuittauksen lukemisen | `WR_CLIENT_RESPONSE_TOO_LARGE` | Ei teeskenneltyä backend-koodia; tuloksen lukuselvitys. |

Teknisten koodien nimet on hyväksytty. Katalogin tapahtuman omistaja,
vaihe, sivuvaikutustila sekä Diagnostics-/tukipakettiprojektio
viimeistellään ennen instrumentointia. Renderer-havainto ei ole luotettu
todiste backendin tapahtumasta eikä uusi yleinen lokinkirjoituskanava.
Esimerkiksi clientin virhekoodi voi olla vain tyypitetty paikallinen
virheluokitus ja testin kohde, kunnes sen sallittu näkyvyys on päätetty.
Sisältöä, rivejä, tokeneita ja raakaa poikkeusta ei lisätä näihin koodeihin.

Tämän palan tulevat testit tarkistavat täsmälliset koodit ja rakenteet:
onnistumisen/no-opin yhdistelmät, kuittauksen tunnistesidonnan,
tilavaihtoehtojen kentät, virheiden status–koodi-parit, kenttäviitteet,
nykytilan eron historialliseen kuittaukseen sekä suomenkielisen palautteen.
Auditin ja kuittauksen vikainjektioissa tarkistetaan myös kannan
muuttumattomuus ja oikea tekninen ensisyy. Pelkkä geneerinen UI-virhe
tai HTTP 500 ei riitä testin odotusarvoksi.
Toteutus ja ohjelmistotestit ovat vielä tekemättä.

## Lisätietojen ja käsittelymerkinnän vastaukset

**Hyväksytty 16.11.2026.** Sisältötallennuksen sopimus laajenee tässä
kahteen muuhun paikalliseen tallennukseen. Hyväksyntä kattaa tämän osion
vastaus- ja revisiontarkennukset, kenttäkoodit sekä tallennuspalautteen.
Tarkat reittinimet ja ajonaikainen kytkentä pysyvät erillisinä toteutuspäätöksinä.
[Kolmen erillisen tietokokonaisuuden malli](local-data-and-module.md#automaattitallennuksen-tietoraja)
sekä [hyväksytty kenttäjako](module-and-desktop.md#muokkausnäkymän-kentät)
säilyvät.

### Yhteinen kuittausmuoto ja erilliset revisiot

Molemmat käyttävät samaa viiden kentän HTTP 200 -kuittausta:
`reportId`, `mutationId`, `section`, `outcome` ja `revision`.
Kuittaus- ja tuloskyselyvastauksen kokonaisraja on edelleen 4 KiB.
`section` laajenee seuraavasti; lisätietoja tai tavoitetilaa ei palauteta
kuittauksessa toistamiseen:

| Tallennus | `section` | Revision sääntö |
| --- | --- | --- |
| Sisältötyöversio; jo hyväksytty | `workingCopy` | Hyväksytty UUID/null-sääntö säilyy. |
| Toimiston lisätiedot; hyväksytty | `officeNotes` | UUID tai ensimmäisen tyhjän no-opin `null`. Todellinen muutos palauttaa aina UUID:n. |
| Käsittelymerkintä; hyväksytty | `handlingState` | Aina UUID, myös muuttumattomassa vastauksessa. Lähtörevisio syntyy jo ensituonnissa. |

Revisio koskee vain vastauksen `section`-osaa. Lisätietojen muutos
ei vaihda sisältötyöversion tai käsittelytilan versiota.
Kuittauksessa ei ole kaikkien kolmen yhteistä raporttirevisiota.
Alkuperäiseen työntekijän viestiin ei ole kirjoitusreittiä.

Sama onnistunut kuittaus palautetaan saman operaation selvityksessä,
vaikka nykyinen arvo olisi sen jälkeen muuttunut. Client hyväksyy sen
vain samalle raportille, jäädytetylle operaatiolle ja tietokokonaisuudelle.
Käyttöliittymä tuntee lähetetyn arvon jäädytetystä pyynnöstä;
kuittausta ei käytetä myöhemmän syötteen korvaamiseen.

### Toimiston lisätiedot

Käyttötapaus on ehdotettu `PUT /work-reports/:reportId/office-notes`.
Pyynnön kuori on `mutationId`,
`expectedRevision` ja `officeNotes`. Revision ensimmäinen arvo on
`null`, jos lisätietoja ei ole vielä koskaan tallennettu.
Teksti on aina merkkijono: tietoinen tyhjennys on `""`,
ei `null` tai puuttuva kenttä.

```json
{
  "mutationId": "65fd938b-742d-4a2c-81db-e9b8f113d473",
  "expectedRevision": null,
  "officeNotes": "Tarkistetaan tarvikkeet ennen laskun tekemistä."
}
```

Ensimmäisen todellisen lisätiedon onnistumiskuittaus:

```json
{
  "reportId": "2b6eaa52-7b44-4ee1-9af9-1dbdbce5ac1d",
  "mutationId": "65fd938b-742d-4a2c-81db-e9b8f113d473",
  "section": "officeNotes",
  "outcome": "changed",
  "revision": "87418305-04b8-4139-a71c-06f747a661dd"
}
```

| Tilanne ajantasaisella lähtörevisiolla | Tulos |
| --- | --- |
| Lisätietoa ei ole ja lähetetään `""` | `unchanged`, `revision: null`; vain operaation kuittaus, ei lisätietotietuetta tai muutos-auditia. |
| Lisätietoa ei ole ja lähetetään tekstiä | `changed`, uusi UUID; lisätieto syntyy, sisältötyöversio ei synny. |
| Tallennettu teksti ja lähetetty teksti ovat samat | `unchanged`, sama lisätiedon UUID; ei uutta muutos-auditia. |
| Tallennettu teksti muutetaan tai tyhjennetään | `changed`, uusi UUID; tietue ja revision olemassaolo säilyvät myös tyhjennyksessä. |
| Aiemmin tyhjennettyyn lisätietoon lähetetään taas `""` | `unchanged`, säilyvä UUID; ei paluuta `null`-revisioon. |

Vanhentunut `expectedRevision` hylätään ennen no-op-vertailua,
vaikka lähetetty teksti olisi sama kuin nykyinen. Saman operaation
olemassa oleva kuittaus tarkistetaan ensin hyväksytyn mallin mukaan.

Hyväksytyt rajat säilyvät: teksti enintään 10 000 UTF-16-koodiyksikköä
ja koko pyyntö enintään 64 KiB UTF-8-tavuina.
Kelvollisen Unicoden, rivinvaihtojen ja tekstin säilyttämisen säännöt
ovat [kenttäsopimuksessa](validation-and-limits.md#hyväksytyt-kenttärajat).
Tekstiä ei typistetä eikä trimmata hiljaisesti; pelkkä välilyöntiteksti
ei automaattisesti muutu tyhjennyskomennoksi.
Toimiston lisätieto ei tarvitse raportin sisältörivien uudelleenlähetystä
tai niiden valmiiksi saattamista.

### Käsittelymerkintä

Käyttötapaus on ehdotettu `PUT /work-reports/:reportId/handling-state`.
Pyynnön kuori on `mutationId`, `expectedRevision` ja
`handlingState`. Tavoitearvot ovat `unhandled` (käsittelemätön) ja
`handled` (käsitelty). Komento asettaa tavoitetilan eikä käännä
nykytilaa sokkona.

```json
{
  "mutationId": "026980cf-d73c-464e-8bae-d81a8fe8c790",
  "expectedRevision": "48f552e2-264e-4a1d-8db1-126bd7e6a733",
  "handlingState": "handled"
}
```

Onnistunut tilanmuutos palauttaa:

```json
{
  "reportId": "2b6eaa52-7b44-4ee1-9af9-1dbdbce5ac1d",
  "mutationId": "026980cf-d73c-464e-8bae-d81a8fe8c790",
  "section": "handlingState",
  "outcome": "changed",
  "revision": "4fd89f70-ec39-422b-b080-30926c06a2c0"
}
```

Ensituonti luo käsittelemättömän tilan ja sen revision samassa
raportin vastaanottotransaktiossa. Tuonnin toisto ei nollaa kumpaakaan.
Siksi `expectedRevision: null` on tässä kelvoton pyyntö, ja myös
`unchanged`-kuittauksen `revision` on aina UUID.
Puuttuva käsittelytietue jo vastaanotetulla raportilla on eheysvirhe:
sitä ei korjata luomalla oletustilaa katselun tai tilakomennon yhteydessä.

Ajantasaisella revisiolla jo voimassa oleva tavoitetila antaa
`unchanged`-kuittauksen. Todellinen muutos kumpaan tahansa suuntaan
antaa uuden revision ja sovitun auditin. Myös tässä vanhentunut
lähtörevisio hylätään ennen no-op-vertailua, ellei saman operaation
onnistumiskuittaus jo ratkaise pyyntöä.

Koko pyyntö mahtuu hyväksyttyyn 1 KiB:n rajaan.
Käsitelty on toimiston oma käsittelymerkintä. Se ei todista laskutusta
tai kaikkien näkymän muutosten tallentumista. Toiminto ei tallenna
sisältöä tai lisätietoja eikä lähetä kuittausta pilveen.

### Tuloskysely ja virheen kohdistus

Hyväksytyt `committed`, `running` ja `unknown` säilyvät.
`committed.receipt` käyttää kyseisen osan kuittausmuotoa.
`running` ja `unknown` eivät saa uusia sisältö- tai tilakenttiä.
Client tarkistaa myös kuittauksen `section`-arvon.
Lisätietojen kuittaus ei koskaan vahvista käsittelymerkintää tai päinvastoin.

Raportin `mutationId`-avaruus on yhteinen sen kolmelle tallennusosalle:
samaa tunnistetta ei hyväksytä saman raportin eri osien uusiksi
operaatioiksi. Kohdeosa kuuluu pyynnön vertailuun.
Näin raportin ja operaation tunnisteella tehtävä tuloskysely pysyy
yksiselitteisenä. Eri yrityksen tai toimijan kuittausta ei palauteta
tämän säännön perusteella; valtuutus ja kuittauksen toimijasidonta
tarkistetaan erikseen. Fyysinen SQLite-avain tarkennetaan skeemassa.

Kadonneen vastauksen jälkeen nykytilan tarkistus vertaa vain kyseisen
osan nykyarvoa ja revisiota kuittaukseen tai jäädytettyyn pyyntöön.
Saman raportin toisen osan muutos ei aiheuta väärää ristiriitaa.
Koskaan kirjoittamattoman lisätiedon nykyarvo on tätä vertailua varten
`""` ja revisio `null`; vanhan tyhjennyksen revisio on UUID.
Lukuhäiriö ei muutu puuttuvaksi lisätiedoksi tai oletuskäsittelytilaksi.

Sama 7 vrk:n kuittaussäilytys, 2 minuutin GET-selvitys,
atominen muutos/revisio/audit/kuittaus sekä työtilan elinkaariraja
ulottuvat näihin molempiin tallennuksiin.
No-op tallentaa vain kuittauksen. Teknisen lokin virhe ei peru committia.
Tulos `unknown`, pyynnön keskeytys tai selvitysajan päättyminen
ei salli kirjoituksen uusintaa. Myöhäisen kirjoituksen sulkeminen
säilyy avoimena teknisenä toteutusporttina myös näille osille.

Julkiset HTTP-statukset ja `WR_…`-koodit ovat samat kuin yllä.
Virheen valinnainen `context.section` laajenee arvoihin `officeNotes`
ja `handlingState`. Näissä osissa kenttävirheillä ei ole rivitunnisteita.
Kenttäviitteet ja hyväksytyt koodit rajataan seuraavasti:

| Kenttä | Sallitut kenttäkoodit |
| --- | --- |
| `officeNotes` | `REQUIRED` puuttuvalle JSON-kentälle, `INVALID_TYPE`, `TOO_LONG`, uusi `INVALID_TEXT` kelvottomalle Unicode-tekstille. Tyhjä merkkijono on sallittu. |
| `handlingState` | `REQUIRED`, `INVALID_TYPE`, uusi `INVALID_VALUE` muulle merkkijonolle kuin `unhandled` tai `handled`. |
| `form` | `UNEXPECTED_FIELD`; ei tuntemattoman kentän nimeä tai arvoa takaisin. |

Näihin kenttävirheisiin käytetään `WR_VALIDATION_FAILED`-vastausta.
Kelvoton JSON, tekninen tunniste tai revision tyyppi käyttää
`WR_INVALID_REQUEST`-vastausta ilman kenttävirhelistaa.
Liian suuri koko pyyntö käyttää `WR_REQUEST_TOO_LARGE`-koodia.
Muuttuneen version ja epäselvän tuloksen koodeja ei yhdistetä
yleiseksi tallennusvirheeksi. Virheiden 8 KiB:n ja kuvaajien 256 tavun
rajat sekä turvallinen suomenkielinen fallback säilyvät.

### Käyttäjäpalaute ja toteutuksen testit

Toimiston lisätiedot käyttää omaa automaattitallennuksen tilaa.
Käsittelymerkintä käyttää erillistä käyttäjän painallusta.
Sen tilapainikkeet ovat pois käytöstä, kun juuri tilanmuutos on
kesken tai epäselvä; uutta vastakkaista tilakomentoa ei jonoteta.
Lisätietojen kirjoittamista tai erillistä sisältötallennusta ei tämän
vuoksi estetä, jos niiden omat tallennusehdot täyttyvät.

Merkitsemisen aikana näytetään **Käsittelymerkintää tallennetaan…**
ja epäselvässä tilanteessa **Käsittelymerkinnän tallennusta ei voitu varmistaa.**
Viimeksi vahvistettu käsittelytila erotetaan keskeneräisestä tavoitteesta.
Listan raporttia ei siirretä toiseen ryhmään ennen vahvistettua tulosta.
Vahvistunutkaan ryhmänmuutos ei sulje raporttia tai hävitä avoimia lisätietoja.

Lisätiedot voi näyttää **Lisätiedot tallennettu**, vaikka
sisältötyöversion tallennus olisi kesken. Koko näkymän **Tallennettu**
edellyttää edelleen kaikkien nykyisten muutosten vahvistumista.
Käsitellyksi merkitseminen ei poista muiden osien virheitä tai
Takaisin-/hylkäystoiminnon suojausta.

Tulevat testit kattavat lisätiedon ensimmäisen tyhjän no-opin,
luonnin, muutoksen, tyhjennyksen ja tyhjennyksen uusinnan;
tilan molemmat suunnat ja muuttumattoman tavoitteen; vanhentuneen
revision myös samalla arvolla; ristikkäisen kuittauksen ja saman
operaatiotunnisteen käytön toisessa osassa; samanaikaiset eri osien
muutokset; vastauksen katoamisen ja myöhemmän UI-syötteen.
Lisäksi testataan auditin/kuittauksen atomisuus, yritys- ja toimijarajat,
kokorajat, tarkat tekniset ja julkiset koodit sekä suomenkielinen palaute.
Backup/restore säilyttää osien revisiot ja kuittaukset saman snapshotin
osana nykyisen palautussuunnitelman mukaisesti.
Tässä ei toteuteta koodia, testejä, skeemaa tai uusia käyttöoikeuksia.
