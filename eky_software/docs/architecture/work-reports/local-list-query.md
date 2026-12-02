# Työraporttilistan haku- ja lajittelupyynnöt

**Haku- ja lajittelupyynnöt hyväksytty 16.11.2026. Ei toteutusta.**
Tämä dokumentti tarkentaa [hyväksyttyä listavastausta](local-read-contract.md)
ja [listan käyttömallia](module-and-desktop.md#listan-suodatus-ja-version-näyttäminen).
Hyväksytyt neljä lajittelua, kaksi käsittelyryhmää sekä 5 / 20 / 50 / 100
-rivivalinta ja oletus 20 säilyvät. Alla olevat query-kentät, hakutapa
ja tekniset rajat on hyväksytty. Tarkka tietokanta-adapteri ja sen
suorituskykynäyttö viimeistellään ennen toteutusta.

## Pyyntö ja oletukset

Paikallinen `GET /work-reports` hyväksyy vain seuraavat query-avaimet,
kunkin enintään kerran. Pyyntö lukee aktiivista yritystyötilaa;
se ei käynnistä pilvihakua.

| Avain | Hyväksytty arvo |
| --- | --- |
| `handlingState` | Pakollinen `unhandled` tai `handled`. |
| `search` | Valinnainen hakuteksti; puuttuva tai pelkkiä välilyöntejä sisältävä haku tarkoittaa kaikkia ryhmän raportteja. |
| `sort` | `cloudReceivedAtDesc` (oletus), `cloudReceivedAtAsc`, `titleAsc` tai `siteAsc`. |
| `page` | Kokonaisluku 1–1 000 000, oletus 1. |
| `pageSize` | 5, 20, 50 tai 100; oletus 20. |

Esimerkiksi:

```text
GET /work-reports?handlingState=unhandled&search=kylpp%C3%A4ri%20esimerkkikuja&sort=cloudReceivedAtDesc&page=1&pageSize=20
```

Käyttöliittymän **Kaikki** tekee kaksi ryhmäkohtaista lukua.
API:ssa ei ole `handlingState=all`-arvoa tai kahden ryhmän yhdistettyä sivua.
Yritys, käyttäjä, SQL-sarake tai vapaa lajittelulauseke eivät kuulu pyyntöön.

Numeroiden siirtomuoto on tavallinen positiivinen desimaalikokonaisluku
ilman etumerkkiä, välilyöntejä, desimaaliosaa, eksponenttia tai etunollia.
Oletusta käytetään vain puuttuvalle avaimelle; annettu tyhjä tai tuntematon
arvo hylätään. Sivutusoffsetin turvallinen kokonaisluku tarkistetaan.
Miljoonan sivun yläraja vastaa [laskulistan nykyistä rajaa](../../../apps/backend/src/modules/invoicing/application/listApprovedInvoices.ts);
se ei tarkoita miljoonan raportin lataamista.

Hakutekstin raja on **200 UTF-16-koodiyksikköä** sekä
URL-dekoodatulle syötteelle ennen normalisointia että normalisoidulle haulle.
Koko suhteellisen polun ja percent-enkoodatun queryn raja on
**4 KiB**. Virheellinen enkoodaus, kontrollimerkit, virheellinen Unicode,
toistetut/tuntemattomat avaimet ja rajan ylitys hylätään; syötettä ei katkaista.
HTTP/parserin on nähtävä toistetut avaimet ennen muuttamista yksiarvoiseksi
olioksi. Rajat tarkistetaan myös backendissä, eivät vain UI:ssa.

Kelvoton moduulin käsittelemä query käyttää hyväksyttyä
`400 / WR_INVALID_REQUEST`-sopimusta turvallisella vakiotekstillä,
ilman hakutekstin kaiutusta tai raportin kirjoituskenttiin viittaavia
kenttävirheitä. Transportin aiemmin torjuma pyyntö käyttää EKYn
nykyistä turvallista yleisvirhepolkua.

## Mistä tekstiä haetaan

Haku kohdistuu raportin näkyvän sisältöversion seuraaviin kenttiin:

- raportin nimi `title`
- kohteen nimi `site.name`
- osoite `site.address`
- taloyhtiö/isännöintitoimisto `site.organizationName`.

Jos toimiston työversio on olemassa, kaikki hakukentät tulevat siitä.
Muuten käytetään alkuperäistä. Tyhjäksi muutettu työversion kenttä
ei saa osumaa alkuperäiseen jääneestä tekstistä.
Taloyhtiökentän osuma näkyy raportin avaamisessa; nykyiseen listavastaukseen
ei lisätä uutta kenttää tämän haun vuoksi.

Ensimmäinen haku ei käy läpi päiväkirjauksia, tarvikkeita tai vapaita
viestikenttiä. Se ei hae Customers- tai Sites-moduulista.

Hyväksytty vertailu:

1. Muodosta vain hakua varten Unicode NFC -muotoinen, suomen kielen mukaan
   pienaakkostettu vertailuteksti. Poista ympäröivät välilyönnit ja
   yhtenäistä peräkkäinen sallittu tyhjätila yhdeksi välilyönniksi.
   Tallennettuja raporttitekstejä ei muuteta.
2. Jaa hakuteksti välilyönneistä hakusanoihin. Jokaisen sanan pitää löytyä
   kokonaisena merkkijonon osana vähintään yhdestä yllä mainitusta kentästä.
   Sanat voivat osua eri kenttiin eikä niiden järjestystä vaadita.
3. Esimerkiksi `kylppäri esimerkkikuja` löytää raportin, jonka nimi sisältää
   ensimmäisen sanan ja osoite jälkimmäisen.
4. `Ä` ja `ä` vastaavat toisiaan, mutta `a` ja `ä` eivät.
   Merkit `%`, `_`, `*`, lainausmerkit ja kenoviiva ovat tavallista
   haettavaa tekstiä; haku ei ole regex-, SQL-, jokeri- tai lausekekieli.

## Järjestys ennen sivutusta

| Valinta | Ensisijainen järjestys | Tasatilanne |
| --- | --- | --- |
| Uusin ensin | `cloudReceivedAt` laskeva täydellä tarkkuudella | Raporttitunniste nouseva. |
| Vanhin ensin | `cloudReceivedAt` nouseva täydellä tarkkuudella | Raporttitunniste nouseva. |
| Raportin nimi A–Ö | Näkyvän version nimi suomenkielisesti nouseva | Pilven vastaanottoaika laskeva, sitten raporttitunniste nouseva. |
| Kohde A–Ö | Ei-tyhjä kohteen nimi; jos sitä ei ole, osoite | Pilven vastaanottoaika laskeva, sitten raporttitunniste nouseva. |

Tekstivertailu ohittaa kirjainkoon ja ympäröivät välilyönnit, säilyttää
suomen aakkosjärjestyksen ja käyttää numero-osille luonnollista järjestystä
(esimerkiksi 2 ennen 10). Kanonisesti samat Unicode-esitykset vertaillaan
samoina. Raporttitunnisteen viimeinen vertailu käyttää UUID:n kanonista
muotoa, ei satunnaista tietokantarivien järjestystä.
Kohteen nimi–osoite-valinta tapahtuu saman sisältöversion sisällä.
Ryhmien järjestys säilyy Käsittelemättömät / Käsitellyt.

Backend/read model tekee järjestyksessä yritys- ja ryhmärajauksen,
tekstihaun, lajittelun, osumamäärän ja sivun rajauksen.
Sivu ja määrä perustuvat samaan johdonmukaiseen lukuun.
Renderer ei järjestä vain saamaansa sivua eikä lataa kaikkien raporttien
sisältöjä haun toteuttamiseksi.

[Laskutuksen nykyinen tekstijärjestys](../../../apps/backend/src/modules/invoicing/infrastructure/approvedInvoiceReadModelMapping.ts)
käyttää `COLLATE NOCASE` -ilmausta. Sitä ei pidetä sellaisenaan näyttönä
suomenkielisestä järjestyksestä. Myös [SQLiten oletus-LIKE](https://www.sqlite.org/lang_expr.html#the_like_glob_regexp_match_and_extract_operators)
käsittelee kirjainkoon oletuksena vain ASCII-alueella.
Work Reportsin normalisointi, suomalainen lajittelu ja parametrisoitu
SQL pysyvät omistavan listalukumallin takana. Tarkka adapteriratkaisu,
indeksit sekä suurimman tuetun paikallisen aineiston resurssirajat
viimeistellään skeeman suunnittelussa. Pelkkä SQLiten oletusvertailu,
sivun jälkijärjestäminen tai uusi ICU-riippuvuus ilman hyväksyntää
eivät ole tämän sopimuksen toteutus.

## Käyttöliittymän pyyntörytmi

Listalla on yhteinen hakukenttä ja
**Kaikki / Käsittelemättömät / Käsitellyt** -suodatin.
Kummallakin ryhmällä säilyvät omat lajittelu-, sivukoko- ja sivuvalinnat.

- Hakutekstin muutos palauttaa molemmat ryhmät sivulle 1.
  Haku käynnistyy 300 ms kirjoitustauon jälkeen;
  Enter käynnistää heti. Virheellinen hakuteksti ei lähetä pyyntöä.
- Lajittelu tai sivukoko palauttaa vain kyseisen ryhmän sivulle 1.
  Käsittelysuodattimen vaihto palauttaa näkyvät ryhmät sivulle 1.
- Piilotettua ryhmää ei haeta jatkuvasti; sen uudet tulokset luetaan
  näkyviin palattaessa. Listaan paluu samasta raportista säilyttää
  hakuehdot ja ohjainvalinnat, mutta päivittää tiedot tarvittaessa.
- Jokainen vastaus sidotaan työtilaan, hakuehtoihin ja pyyntöjärjestykseen.
  Vanhentunut vastaus ei vaihda uudempaa listaa. Uutta hakua odotettaessa
  vanhoja rivejä ei esitetä uuden haun tuloksina.
- Tyhjä tulos kertoo **Ei hakua vastaavia työraportteja**.
  Lukuvirhe ei näytä tyhjää onnistunutta hakua; hakuteksti säilyy
  ja **Yritä uudelleen** toistaa vain kyseisen luvun.
- Sivun katoamisen rajattu korjaus sekä kahden ryhmän mahdollisen
  vanhenemisen käsittely noudattavat [hyväksyttyä listavastausta](local-read-contract.md).

Hakuteksti ja täydellinen query-URL voivat sisältää yritystietoa.
Niitä ei kirjata teknisiin lokeihin tai julkiseen CI-tulosteeseen.
Virheilmoitukset ja diagnostiikka käyttävät EKYn yhteistä rakennetta.

## Tuleva näyttö

Testaa kaikki oletukset ja neljä lajittelua, rajat, tyhjä haku,
toistetut query-avaimet, suomalaiset kirjaimet, Unicode-esitykset,
kirjaimelliset jokerimerkit sekä samannimisten/samanaikaisten raporttien
vakaa järjestys usean sivun yli. Varmista osuma muulta kuin ensimmäiseltä
sivulta, työversion tyhjä kenttä, kahden ryhmän eri asetukset,
myöhäiset vastaukset, työtilan vaihto ja turvallinen virhepolku.
Listan metadata- ja kapasiteettimalli hyväksyttiin
[kohdassa 4](desktop-storage-and-recovery.md#listan-haku-ja-indeksit):
backendin fi-vertailu ennen sivutusta sekä 10 000 rivin / 32 MiB:n budjetti.
Suorituskyky ja suomalainen vertailu todistetaan valitulla adapterilla;
tämä dokumentti ei väitä niitä toteutetuiksi.
