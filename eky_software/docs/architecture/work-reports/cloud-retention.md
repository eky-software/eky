# Pilviraportin säilytys ja lähetyksen uusinta

**365 vuorokauden säilytys ja toistonestomerkintä hyväksytty 17.11.2026.**
Hyväksyntä kattaa ensimmäisestä pysyvästä pilvivastaanotosta alkavan
säilytysajan sekä yrityskohtaisen merkinnän, joka estää poistetun
raporttitunnisteen uuden tallennuksen. Merkintä säilyy niin kauan kuin
yrityksen raporttivälitys samalla tunnisteavaruudella ottaa lähetyksiä
vastaan. [Pilvivälityksen siirtosopimus](cloud-relay.md#ensimmäinen-siirtosopimus)
omistaa lähetyksen valtuutuksen ja pysyvän raporttitunnisteen.
Tarkka TTL-asetus, fyysinen tallennusrakenne ja pilvipalautuksen
todentamissopimus viimeistellään toteutussuunnittelussa.

## Raportin saatavuus ja poistaminen

Hyväksytty pilven hakuaika on **365 vuorokautta** ensimmäisestä pysyvästä
pilvivastaanotosta. Tämä antaa toimistolle varan verkkokatkoihin ja
paikallisen varmuuskopion palautukseen. Soveltuvuus tarkistetaan yrityksen
todellisen vuosimäärän, raporttikokojen, työtilan palautustarpeen ja
[haun hyväksyttyjen rajojen](read-api.md#hyväksytyt-haun-aika--ja-määrärajat)
perusteella ennen pilottia. Uusinta tai lukuhaku pitää alkuperäisen
vastaanottoajan ja määräajan ennallaan.

Functions tarkistaa saatavuuden omalla palvelinajallaan jokaisessa
raporttiluvussa. Vanhentuneet raportit rajataan sivuhaun tuloksista
siten, että sivutus etenee edelleen kelvollisessa avainjärjestyksessä.
Ennen määräajan päättymistä hyväksytty sivupyyntö voi valmistua sen
jälkeen. Jo SQLiteen tuotu raportti säilyy paikallisessa työtilassa
oman elinkaarensa ja [varmuuskopiorajansa](local-data-and-module.md)
mukaisesti.

Poiston ehdotus on Firestoren TTL raporttidokumentin palvelimen
asettamalle määräajalle. Firestoren fyysinen poisto tapahtuu viiveellä,
joten Functions vastaa myös vanhentuneen sisällön lukukiellosta.
Pilvivarmistusten ja palautuksen säilytyssopimus täsmennetään ennen
oikeaa käyttöä. Palautus säilyttää alkuperäiset määräajat.
[Firestore TTL](https://firebase.google.com/docs/firestore/ttl)

## Pysyvä raporttitunniste

Pilvi tallentaa hyväksytyn mallin mukaan yrityksen ja `reportId`:n
perusteella pienen toistonestomerkinnän. Raportti ja merkintä luetaan samassa
Firestore-transaktiossa ja luodaan yhdessä. Merkintä voi koostua
yritysrajatusta dokumenttiavaimesta ja formaattiversiosta. Se säilyy
niin kauan kuin yrityksen raporttivälitys samalla tunnisteavaruudella
voi ottaa lähetyksiä vastaan.
Raportin määräajassa poistuva dokumentti sisältää varsinaisen
raporttitekstin ja alkuperäisen lähettäjän.
[Firestore-transaktiot](https://firebase.google.com/docs/firestore/manage-data/transactions)

| Palvelimen tila valtuutetulle pyynnölle | Hyväksytty käsittely |
| --- | --- |
| Tunniste vapaa ja sisältö kelvollinen | Luo raportti ja toistonestomerkintä atomisesti. Kuittaa vasta vahvistetun tallennuksen jälkeen. |
| Alkuperäinen on vielä saatavilla | Sama yritys, lähettäjä ja sisältö saavat aiemman kuittauksen. Palvelin johtaa yrityksen vahvistetusta jäsenyydestä. Eri lähettäjä tai sisältö samassa yrityksessä saa rajatun ristiriitapalautteen. |
| Toistonestomerkintä on olemassa ja raportti on vanhentunut tai poistettu | Pysäytä uusinta. Käytä yleistä tunnisteen käyttämisen eston virhettä ilman ilmoitusta aiemman raportin tekijästä, sisällöstä tai vastaanottoajasta. |
| Raportilla ei ole vaadittua toistonestomerkintää tai parin eheys on epävarma | Palvelun aineistovirhe. Selvitys kuuluu ylläpidolle. |

Android pysäyttää automaattisen uusinnan pysyvään estoon, säilyttää
lukitun raportin ja ohjaa työntekijän ottamaan yhteyttä toimistoon.
Ehdotettu palaute on ”Raportin lähetystä ei voi jatkaa. Ota yhteys
toimistoon.” Käyttöliittymä ei merkitse epäselvää lähetystä
vastaanotetuksi. Tarkka virhekoodi, tilapäisen häiriön uusintaviive ja
työntekijän seuraavat toiminnot kuuluvat
[lähetysjonon sopimukseen](android.md#tallennus-ja-lähetys).
[Pilven kirjautuminen, oikeudet, työtilasidonta ja käyttörajat](cloud-access-and-limits.md)
on hyväksytty kohdassa 2. Myös [Androidin offline-jono, lähetys ja pilvikuittaus](android-delivery.md)
on hyväksytty kohdassa 3. [Desktopin SQLite ja palautus](desktop-storage-and-recovery.md) hyväksyttiin kohdassa 4.

Jos palautus voisi hävittää käytettyjä tunnisteita mutta jättää
aiemmin tuotuja raportteja desktopiin, lähetykset pysyvät suljettuina
kunnes tunnisteiden eheys on varmistettu. Sama vaatimus kattaa
ylläpitopoistot ja vanhentuneen aineiston palautuksen. Pysäyttävän
aineistovirheen raja ja menettely suunnitellaan erikseen.

## Myöhempi todentaminen

- Kadonnut kuittaus ja rinnakkainen uusinta aktiivisen säilytysajan
  sisällä palauttavat saman vastaanottoajan ja jättävät yhden raportin.
- Uusinta määräajan jälkeen, sekä ennen fyysistä poistoa että sen
  jälkeen, ei luo raporttia uudelleen. Toisen yrityksen tai lähettäjän
  pyynnöt eivät paljasta alkuperäisen tietoja.
- Vanhentunut raportti jää pois työntekijän ja toimiston luvusta myös
  silloin, kun TTL ei ole vielä poistanut dokumenttia. Sivutus toimii
  rajan ja ankkuriraportin poistumisen yli.
- Paketoidussa desktopissa jo tuotu alkuperäinen ja toimiston muokkaukset
  säilyvät. Palautus säilyttää hyväksytyt raportit ja toistoneston
  omissa kohteissaan. Lokit sisältävät vain sovitut tekniset tiedot.
