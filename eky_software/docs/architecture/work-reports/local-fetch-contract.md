# Paikallisen hakuoperaation vastaussopimus

**Vastausrakenteet ja virhekoodit hyväksytty 17.11.2026. Ei toteutusta.**
Hyväksyntä koskee haun käynnistys-, tila- ja keskeytysvastauksia,
puuttuvan tilatiedon esitystä sekä tässä nimettyjä DTO-kenttiä, tiloja,
HTTP–koodi-pareja ja virhekoodeja. Se tarkentaa hyväksyttyä
[paikallista operaatiomallia](local-api.md#pilvihaku-paikallisena-operaationa),
[tilakyselyä ja säilytystä](local-api.md#hyväksytty-tilakysely-ja-näkymän-elinkaari)
sekä [vastaanoton pysäytysrajaa](reception.md#perumisen-ja-aikarajan-tarkennus).
Myös [päättämisen tarkennus](fetch-finalization.md) on hyväksytty 17.11.2026:
`completionErrorCode`, laajennettu tila–syy-sääntö, kilpailutilanteiden
käyttäjäpalaute ja POSTien odotusrajat kuuluvat nyt tähän sopimukseen.
[Käynnistysluvan sopimus](fetch-start-admission.md) hyväksyttiin 17.11.2026.
Se lisää valmistelupyynnön ja kertakäyttöisen luvan start-pyyntöön.
Valmistelun tarkat vastaukset ja virhekoodit omistaa sama sopimus.

## Omistajuus ja yhteinen kuori

Work Reportsin käyttötapaus omistaa operaation tilan ja vahvistetun
tallennustuloksen. HTTP-adapteri omistaa alla olevan siirtomuodon,
API-client suljetun lukijan ja web-feature suomenkielisen esityksen.
Domain ei tunne HTTP-statuksia. Electronin proxy välittää vain erikseen
sallitut paikalliset reitit. Tämä ei lisää pilven kirjoitusoikeutta.

Säilytetään [paikallisen vastaussopimuksen](local-response-contract.md)
suora onnistumis-DTO ja `{ error: string, code: string }` -virhekuori.
Ei uutta yleistä virhepakettia, `schemaVersion`-kenttää tai
`meta.requestId`-kuorta. Pilven vastausversio on eri sopimus.
Backend ja client toimitetaan saman desktop-version osina.

Kaikki nimetyt kentät ovat pakollisia, ellei muuta sanota. Tuntematon
kenttä, väärä tyyppi, tila–syy-yhdistelmä tai HTTP–koodi-pari hylätään.
Tunniste validoidaan 36 ASCII-merkin kanoniseksi UUIDv4:ksi ja luodaan
käyttöliittymässä kryptografisella satunnaislähteellä. Se ei ole raportin
`reportId`, tallennuksen `mutationId` tai käyttöoikeustodiste.
Toimija, yritys ja runtime vahvistetaan erikseen luotetusta kontekstista.

## Yhteinen tilakuva

Käynnistys, tunnetun operaation tilaluku ja keskeytys palauttavat saman
kahdeksan kentän tilakuvan. Koko body on enintään hyväksytyt **4 KiB**.

| Kenttä | Hyväksytty tyyppi ja merkitys |
| --- | --- |
| `operationId` | Operaation UUID; sama kuin tunnettuun operaatioon kohdistuvassa pyynnössä. |
| `statusVersion` | Positiivinen turvallinen JSON-kokonaisluku, alkaen 1:stä. Kasvaa näkyvän tilakuvan muuttuessa; ei nollaudu saman operaation aikana. |
| `state` | `running`, `stopping`, `completed`, `stopped` tai `failed`. |
| `newReportCount` | Varmasti tämän kierroksen luomien paikallisten alkuperäisten määrä, kokonaisluku 0–1 000. |
| `duplicateReportCount` | Varmasti samoiksi alkuperäisiksi todettujen aiempien raporttien määrä, kokonaisluku 0–1 000. |
| `reasonCode` | `null` tai alla nimetty suljettu `WR_FETCH_…`-syykoodi, enintään 64 ASCII-merkkiä. Ei vapaata virhetekstiä. |
| `writeOutcomePending` | Boolean: onko jo aloitetun paikallisen raporttitransaktion tulos vielä selvittämättä. Ei tarkoita tilakyselyn verkkohäiriötä. |
| `completionErrorCode` | `null`, `WR_FETCH_STORAGE_FULL`, `WR_FETCH_LOCAL_SAVE_FAILED` tai `WR_FETCH_INTERNAL_ERROR`; ensimmäinen aito erillinen myöhempi paikallinen päättämis-/selvityshäiriö. |

Laskurien summa on enintään hyväksytty 1 000. Laskurit eivät sisällä
virheellistä raporttia tai vielä epäselvää kirjoitusta, joten ne eivät
yksin ole kaikkien käsiteltyjen raporttien budjettilaskuri.
Mukana ei ole tuntematonta jäljellä olevaa määrää, prosenttia,
raporttitunnisteita, rivejä, tokenia tai cursor-arvoa.

| `state` | `reasonCode` ja `writeOutcomePending` | Käyttäjän tulkinta |
| --- | --- | --- |
| `running` | `null`, `false` | Haku jatkuu; varmistetut määrät päivittyvät. Tavallinen käynnissä oleva transaktio ei yksin ole epäselvä tulos. |
| `stopping` | Pysäytys- tai virhesyy, boolean tuloksen mukaan | Seuraavia töitä ei aloiteta. Omistetut työt päätetään ja mahdollinen kirjoitus selvitetään; tämä ei ole päätetila. |
| `completed` | `null`, `false` | Sovittu sivutus päättyi normaalisti. Myös oikeasti tyhjä valmis haku on mahdollinen. |
| `stopped` | Pysäytyssyy, `false` | Käyttäjän keskeytys, turvaraja tai kontekstin sulkeutuminen päätti haun. Varmistetut tuonnit säilyvät. |
| `failed` | Virhesyy tai pysäytyssyy yhdessä ei-null `completionErrorCode`:n kanssa; pending aina `false` | Haku päättyi virheeseen; varmistetut tuonnit säilyvät. Koko haun rollbackia ei luvata. |

`completionErrorCode` saa olla ei-null vain `stopping`- ja `failed`-tilassa.
`running`, `completed` ja `stopped` vaativat null-arvon. Virheen vuoksi
päättyvä haku käyttää `failed`-tilaa myös silloin, kun ensisyy oli peruminen.
Koodin muuttuminen kasvattaa tilaversiota; päätetilan jälkeen se ei muutu.

`writeOutcomePending: true` sallitaan vain `stopping`-tilassa.
Sen aikana ei julkaista päätetilaa eikä käynnistetä uutta hakua.
Jos tulosta ei saada selville, käytetään nykyistä runtime-recovery-rajaa;
tilaa ei siivota pois tai muuteta valmiiksi aikarajan perusteella.
Käyttöliittymän lukuhäiriö on tästä erillinen tila.

Ensimmäinen voimaan tullut pysäytys tai virhe säilyttää ensisyyn.
Myöhempi perumispyyntö ei peitä jo havaittua virhettä; myöhäinen commit
voi kasvattaa varmistettua määrää, mutta ei kumota pysäytystä.
Jos pysäytyksen jälkeen ilmenee erillinen tallennus-/selvityshäiriö,
se säilytetään teknisenä lisähavaintona. Vakava lisähäiriö ja sen
käyttäjäpalaute on hyväksytty [päättämisen sopimuksessa](fetch-finalization.md);
sitä ei hävitetä muuttamalla alkuperäistä syytä tai julkaisemalla
epävarmaa päätetilaa.

### Hyväksytyt syykoodit

Pysäytyssyyt kuuluvat `stopping`- tai `stopped`-tilaan. Kun erillinen
lisävirhe on todettu, sama ensisyy saa säilyä `failed`-tilassa ei-null
`completionErrorCode`:n rinnalla:

| Koodi | Merkitys |
| --- | --- |
| `WR_FETCH_CANCELLED` | Käyttäjän keskeytyspyyntö tuli voimaan. |
| `WR_FETCH_TIME_LIMIT` | Koko kierroksen 15 minuutin raja tuli vastaan. |
| `WR_FETCH_REPORT_LIMIT` | 1 000 raportin raja esti lisätyön. |
| `WR_FETCH_REQUEST_LIMIT` | 400 pilvi-GET-yrityksen raja esti lisätyön. |
| `WR_FETCH_CONTEXT_ENDED` | Omistava istunto, työtila tai runtime sulki operaation. Vanhaan näkymään ei silti julkaista tulosta uuden kontekstin kautta. |

Virhesyyt kuuluvat `stopping`- tai `failed`-tilaan:

| Koodi | Merkitys ja käyttäjän seuraava toimi |
| --- | --- |
| `WR_FETCH_AUTH_REQUIRED` | Pilvi-istuntoa ei voitu vahvistaa sovitulla uusinnalla. Kirjaudu pilveen uudelleen; paikalliset raportit säilyvät. |
| `WR_FETCH_ACCESS_DENIED` | Vahvistettu pilvioikeuden esto. Selvitä oikeus ylläpidon kanssa. |
| `WR_FETCH_SOURCE_MISMATCH` | Pilven ja paikallisen työtilan sidonta ei vastaa sovittua. Haku pysähtyy ilman vieraan yrityksen tietoja. |
| `WR_FETCH_NETWORK_FAILED` | Verkkoyhteys epäonnistui. Tarkista yhteys ja yritä myöhemmin käsin. |
| `WR_FETCH_PAGE_TIMEOUT` | Sivuyrityksen 30 sekunnin aika loppui. Tämä on eri syy kuin koko kierroksen aikaraja. |
| `WR_FETCH_RATE_LIMITED` | Palvelu rajoitti pyyntöjä. Odota ennen uutta manuaalista hakua. |
| `WR_FETCH_SERVICE_UNAVAILABLE` | Pilvipalvelun tunnettu tilapäinen häiriö. Yritä myöhemmin. |
| `WR_FETCH_VERSION_UNSUPPORTED` | Vastauksen tai raportin versio ei ole tuettu. Tarkista päivitys tai ota yhteys ylläpitäjään. |
| `WR_FETCH_CURSOR_INVALID` | Kohdassa 5 hyväksytty varmennettu pilven invalid_cursor; aloita uusi haku käsin. |
| `WR_FETCH_RESPONSE_INVALID` | Vastaus, sivutus tai pilven pyyntösopimus ei ole kelvollinen. Selvitys tarvitaan; raakaa vastausta ei näytetä. |
| `WR_FETCH_REPORT_INVALID` | Pilviraportti ei vastaa hyväksyttyä sisältösopimusta. Selvitys tarvitaan. |
| `WR_FETCH_ORIGINAL_CONFLICT` | Alkuperäinen poikkeaa paikallisesta. Aiempi alkuperäinen ja toimiston muutokset säilyvät. |
| `WR_FETCH_STORAGE_FULL` | Paikallinen tallennustila on todetusti loppunut. Vapauta tilaa ennen uutta hakua. |
| `WR_FETCH_LOCAL_SAVE_FAILED` | Paikallisen tallennuksen tai sen tuloksen varmistuksen häiriö. Ei yksin väitettä yksittäisen transaktion rollbackista; määrät vahvistetaan erikseen. |
| `WR_FETCH_INTERNAL_ERROR` | Muu luokittelematon häiriö. Turvallinen yleispalaute ja ylläpidon selvitys. |

Pilvireitin HTTP-koodia ei kopioida paikallisen tilaluvun HTTP-statukseksi.
Palvelun tuntematon 5xx tai virhebody ei muutu keksityksi tarkaksi syyksi.
Tarkempi turvallinen ensisyy säilytetään diagnostiikassa, jos se tiedetään.
Käyttäjäteksti ja seuraava toimi tulevat paikallisesta i18n-kartasta;
vastaukseen ei lisätä vapaata viestiä tai automaattiseen POSTiin ohjaavaa
`retryable`-kenttää. Pilven Retry-Afterin mahdollinen välitys on erillinen
tarkennus; sen puuttuminen ei oikeuta automaattiseen uusintaan.

## Käynnistyksen vastaus

Hyväksytty reitti on `POST /work-report-fetches`, body tasan
`{ operationId, startPermit }`, yhteensä enintään 1 KiB.
Lupa saadaan ensin [hyväksytyllä valmistelupyynnöllä](fetch-start-admission.md).
Paikallinen oikeus, runtime ja kertakäyttöinen lupa tarkistetaan
ennen uuden operaation rekisteröimistä. Luvan kulutus ja rekisteröinti
ovat yksi atominen päätös. Säilytetyn oman operaation palautus ei
käynnistä uutta työtä eikä kuluta toisen operaation lupaa.

- **HTTP 202:** uusi operaatio rekisteröitiin tähän runtimeen. Vastaus on
  tilakuva, ei pysyvän raporttitallennuksen kuittaus. Haku voi ehtiä
  muuttaa tilaansa jo ennen vastauksen lähettämistä; client lukee `state`:n.
- **HTTP 200:** sama oman kontekstin tunniste on yhä säilytetty.
  Palautetaan nykyinen tilakuva eikä aloiteta toista hakua.
- **HTTP 409 / `WR_FETCH_START_PERMIT_INVALID`:** uuden operaation
  lupa ei kelpaa. Startia ei uusita automaattisesti; uuteen käyttäjän
  hakuyritykseen hankitaan uusi lupa uudella operaatiotunnisteella.
- **HTTP 409 / `WR_FETCH_BUSY`:** toinen operaatio on yhä aktiivinen tai
  sen kirjoitustulos on epäselvä. Toisen operaation tunnistetta ei palauteta.
- **HTTP 503 / `WR_FETCH_UNAVAILABLE`:** runtime torjui tämän uuden
  operaation varmasti ennen rekisteröintiä ja työn käynnistämistä.
  Koodi ei todista aiemman kadonneen käynnistyspyynnön kohtaloa.

Säilytetyn saman tunnisteen luku tarkistetaan ennen uuden haun estoa,
jotta epäselvän oman operaation tila voidaan palauttaa ilman uutta työtä.
Sidonta toiseen toimijaan tai kontekstiin ei palauta vierasta tilaa eikä
salli tunnisteen uudelleenkäyttöä säilytetyn merkinnän yli; käytetään alla
kuvattua turvallista puuttuvan operaation vastausta.

Pilvi-istunnon selvitys ja pilvihaku kuuluvat rekisteröityyn operaatioon.
Niiden häiriö näkyy sen tilakuvassa. Paikallisen session 401 säilyy
erillisenä eikä automaattisesti ohjaa Firebase-kirjautumiseen.
Kadonnut, liian suuri tai kelvoton käynnistysvastaus selvitetään
tunnetun tunnisteen GETillä. Uutta POSTia ei lähetetä automaattisesti.

Esimerkki uuden haun HTTP 202 -vastauksesta:

```json
{
  "operationId": "d9a212ea-14e2-4a2f-8778-cd1c97f6e2db",
  "statusVersion": 1,
  "state": "running",
  "newReportCount": 0,
  "duplicateReportCount": 0,
  "reasonCode": null,
  "writeOutcomePending": false,
  "completionErrorCode": null
}
```

## Tilan lukuvastaukset ja puuttuva tilatieto

`GET /work-report-fetches/:operationId` palauttaa **HTTP 200** ja
tilakuvan kaikissa tunnetuissa tiloissa, myös `failed`-tilassa.
Luvun onnistuminen ei siis tarkoita haun onnistumista.

Esimerkki normaalisti valmistuneesta hausta:

```json
{
  "operationId": "d9a212ea-14e2-4a2f-8778-cd1c97f6e2db",
  "statusVersion": 6,
  "state": "completed",
  "newReportCount": 3,
  "duplicateReportCount": 12,
  "reasonCode": null,
  "writeOutcomePending": false,
  "completionErrorCode": null
}
```

`GET /work-report-fetches/current` palauttaa **HTTP 200** ja tasan yhden
kentän: `operation`, jonka arvo on sama tilakuva tai `null`.
Aktiivinen oma operaatio on etusijalla, muuten palautetaan viimeisin
säilytetty oma päätetila. Ei löydy -tulos näyttää näin:

```json
{
  "operation": null
}
```

Tämä tarkoittaa vain, ettei omassa nykyisessä kontekstissa ole luettavaa
tilaa. Se ei todista tyhjää pilveä, tekemätöntä hakua tai muiden
toimijoiden operaatioiden puuttumista. Koko kuoren raja on 4 KiB.
Lukuvirhe ei saa muuttua `null`-vastaukseksi.

Tunnetun tunnisteen GET tai cancel palauttaa **HTTP 404** samalla
turvallisella tavalla, kun operaatiota ei ole saatavilla tai se kuuluu
vieraaseen toimija-/yritys-/runtime-kontekstiin:

```json
{
  "error": "Work report fetch is not available.",
  "code": "WR_FETCH_NOT_FOUND"
}
```

Ei `context`-kenttää, laskureita tai väitettä vanhenemisesta.
API-client muuntaa juuri tunnetun status–koodi-parin puuttuvan tilatiedon
käyttäjäpalautteeksi. Geneerinen 404, katkennut JSON tai tuntematon koodi
ei ole todiste siitä, että kyseisen operaation tila puuttuu.
Tämän vastauksen jälkeen ei käynnistetä automaattista luku- tai POST-silmukkaa.
Käyttäjä voi aloittaa erikseen uuden haun uudella tunnisteella, kun
nykyinen konteksti on käyttökelpoinen; backend valvoo aktiivisen haun rajaa.

Vastauksia ei tallenneta HTTP-välimuistiin. Määrät ja versio muodostavat
yhden johdonmukaisen snapshotin. Client soveltaa hyväksyttyä
konteksti-, operaatio- ja tilaversiojärjestystä myös `current`-vastaukseen:
vanha `null` ei saa tyhjentää myöhemmin käynnistetyn haun näkymää.

## Keskeytyksen vastaus

`POST /work-report-fetches/:operationId/cancel` ei sisällä bodya.
Pyyntö ei poista raportteja eikä kumoa jo vahvistettua committia.

- **HTTP 202:** pysäytys on voimassa, mutta operaatio ei ole vielä päättynyt.
  Tilakuva on `stopping`; `writeOutcomePending` kertoo selvitystarpeen.
- **HTTP 200:** operaatio ehti jo päättyä tai pysäytys valmistui heti.
  Palautetaan muuttumaton `completed`-, `stopped`- tai `failed`-tulos.
  Myöhäinen peruminen ei vaihda valmistunutta tulosta perutuksi.
- **HTTP 404 / `WR_FETCH_NOT_FOUND`:** kohteen tilaa ei saada.
  Tämä ei ole kuittaus onnistuneesta perumisesta.

Saman säilytetyn operaation toistuva keskeytyspyyntö ei luo uutta
operaatiota tai uutta pysäytyssyytä. Vastaus kertoo nykyisen tilan.
Kadonnut vastaus selvitetään GETillä; UI ei merkitse hakua perutuksi
pelkän painalluksen tai aikakatkaisun perusteella. Jos luettu tila on
edelleen `running`, käyttäjä voi pyytää saman operaation keskeytystä
uudelleen. Automaattista POST-uusintaa ei lisätä.

Esimerkki perumisesta, jonka aikana kirjoitustulos vielä selvitetään:

```json
{
  "operationId": "d9a212ea-14e2-4a2f-8778-cd1c97f6e2db",
  "statusVersion": 5,
  "state": "stopping",
  "newReportCount": 2,
  "duplicateReportCount": 12,
  "reasonCode": "WR_FETCH_CANCELLED",
  "writeOutcomePending": true,
  "completionErrorCode": null
}
```

Esimerkit kuvaavat vaihtoehtoisia polkuja, eivät samaa perumisen jälkeen
onnistuneeksi muuttuvaa hakua. Kun peruminen on vahvistettu ja kirjoitus
selvitetty ilman lisävirhettä, tila on `stopped`; todettu lisävirhe
vaatii `failed`:in. Ensisyy säilyy ja laskurit sisältävät vain
varmistetun lopputuloksen.

## Paikallisen pyynnön virheet ja diagnostiikka

HTTP-virhebody käyttää enintään hyväksyttyä **8 KiB**. Tässä pienessä
pyynnössä ei palauteta lomakkeen kenttävirhelistaa tai raporttisisältöä.
`error` on kiinteä enintään 160 ASCII-merkin fallback, `code` enintään
64 ASCII-merkkiä. Hyväksytyssä virhekuoressa ei ole muita kenttiä.

| HTTP | Koodi | Soveltaminen |
| --- | --- | --- |
| 400 | `WR_INVALID_REQUEST` | Kelvoton body, tunniste, ylimääräinen parametri tai muu väärä pyyntökuori. |
| 413 | `WR_REQUEST_TOO_LARGE` | Pyyntö ylittää hyväksytyn koon. |
| 403 | `WR_FORBIDDEN` | Paikallinen toiminto-oikeus puuttuu. |
| 404 | `WR_FETCH_NOT_FOUND` | Puuttuva tai vieras operaation tila edellä kuvatulla tavalla. |
| 409 | `WR_FETCH_BUSY` | Uutta hakua ei voi aloittaa toisen ollessa selvittämättä. |
| 409 | `WR_FETCH_START_PERMIT_INVALID` | Uuden operaation start-lupa ei ole kelvollinen. |
| 409 | `WR_FETCH_ALREADY_REGISTERED` | Vain valmistelureitti: oma operaatio on jo rekisteröity; selvitä sen tila GETillä. |
| 503 | `WR_FETCH_UNAVAILABLE` | Uusi operaatio estettiin varmasti ennen käynnistystä. |
| 503 | `WR_FETCH_STATUS_UNAVAILABLE` | Omistava tilasäilö ei pysty vastaamaan luotettavasti; ei `null` tai tekaistu 404. |

Ennen moduulin tunnistusta syntyvät session-/proxy-virheet ja
odottamaton 500 käyttävät nykyistä turvallista `{ error: string }`-fallbackia.
Ne eivät tarvitse keinotekoista Work Reports -koodia.
Paikallinen 401, pilven auth-syy, operaation `failed` ja tilan
lukemisen häiriö testataan erillisinä.

[Koko diagnostiikkaketju](quality-and-testing.md#hakuoperaation-tila-ja-diagnostiikka)
on osa tätä käyttötapausta. Asynkronisen haun virhe ei saa jäädä
lokittamatta vain siksi, että käynnistys-POST palautti jo 202:n ja
tilan GET palauttaa 200:n. Toisaalta jokainen myöhempi luku samasta
`failed`-tilasta ei luo uutta virhetapahtumaa.
Rendererin tilakyselyhäiriö ei todista backendin tai pilven vikaa.

## Tuleva näyttö ja avoimet tarkennukset

Tulevat sopimustestit tarkistavat kaikki sallitut ja kielletyt
tila–syy–lisävirhe–pending-yhdistelmät, HTTP-parit, laskurirajat, saman operaation
versiojärjestyksen, 4/8 KiB:n rajat sekä clientin turvallisen fallbackin.
Niissä erotetaan kadonnut käynnistys/peruminen, työtilan vaihto,
toisen toimijan tunniste, vanha `current: null` ja aidosti tyhjä valmis haku.
HTTP 200 / `failed` todentaa myös oikean käyttötapauksen
diagnostiikkatapahtuman, ei vain HTTP-middlewarea.
Virhekoodi, sivuvaikutus ja suomenkielinen palaute tarkistetaan erikseen.

[Päättämisen ja odotusrajojen sopimus](fetch-finalization.md) sekä
[tapahtumasopimus](quality-and-testing.md#haun-hyväksytty-tapahtumasopimus)
on hyväksytty yhtenä kokonaisuutena. [Käynnistysluvan elinkaari](fetch-start-admission.md)
ja valmistelupyynnön viiden sekunnin odotusraja on myös hyväksytty.
Omistavan runtimen
rekisteröinti, sulku ja epäselvän kirjoituksen selvitys tarvitsevat oman
toteutusnäyttönsä. [Seuraavan pilvisivutuspaketin](cloud-read-integrity.md#virheiden-näkyvyys-ja-tuleva-näyttö)
uusi `WR_FETCH_CURSOR_INVALID`-syy on hyväksytty kohdassa 5 ja kuuluu yllä
hyväksyttyyn enumiin. Katalogin ja asiakassovittimen kytkentä tehdään toteutuksessa.
Identiteettivaiheen hyväksyntäportti säilyy.
