# ADR-0013: Firebase työraporttien pilvivälityksessä

## Tila

Hyväksytty suunnittelupäätös. Kirjattu 24.11.2026.

## Päätös

Työntekijä lähettää Androidista valmiin raportin. Toimisto hakee sen
myöhemmin desktopille. EKY käyttää tähän välitykseen kolmea palvelua.

- **Firebase Authentication** tunnistaa käyttäjän Google-kirjautumisella.
  EKY voi hyväksyä työntekijän ja toimiston tilit ylläpidossa ja lisätä
  myöhemmin käyttäjiä samalla menettelyllä.
- **Cloud Functions for Firebase** tarjoaa toisen sukupolven HTTPS-funktiot
  (`onRequest`). Android ja desktop käyttävät samaa versionoitua
  JSON-sopimusta. Funktio varmentaa ID-tokenin ja tarkistaa palvelimen
  tiedoista hyväksytyn tilin, aktiivisen yritysjäsenyyden ja toimintoon
  tarvittavan oikeuden jokaisella raporttipyynnöllä.
- **Cloud Firestore Standard (Native mode)** säilyttää lähetyksessä lukitun
  raportin. Työntekijä voi lukea omat raporttinsa ja toimisto yrityksensä
  raportit. Asiakkaiden suora pääsy Firestoreen estetään. Tietokantaa
  käyttää pilvivälityksen palvelinpuolen sovitin.

## Perustelut

Työmaalla lähetys ja toimistossa vastaanotto voivat tapahtua eri päivinä.
Hallittu kirjautuminen ja HTTPS-funktiot pitävät ylläpitotyön pienenä.
EKY voi tarkistaa sekä lähetykset että haut yhdessä palvelurajassa ja
ylläpitää samaa rajapintaa Kotlin- ja desktop-sovelluksille.

Yksi valmis raportti sopii dokumentiksi, ja haku rajautuu yritykseen tai
lähettäjään. Firestore voi tallentaa raportin ja yrityskohtaisen
toistonestomerkinnän samassa transaktiossa. Jos kuittaus katoaa, saman
lähetyksen uusinta palauttaa alkuperäisen kuittauksen raportin säilytysaikana.
Realtime Databasessa raporttihaut vaatisivat erillisiä hakupolkuja.
PostgreSQL:n relaatiomallia arvioidaan erikseen, jos yrityksen asiakas- ja
laskutietojen synkronointi koneiden välillä tulee ajankohtaiseksi.

## Seuraukset

Päätös rajautuu työraporttien välitykseen. Laajemman ERP:n pilviruntimea
ohjaa [ADR-0004](ADR-0004-local-backend-runtime.md) ja tietokantavalintoja
[ADR-0006](ADR-0006-local-database-and-query-layer.md).
[Pilvivälityksen suunnitelma](../architecture/work-reports/cloud-relay.md)
kokoaa vaihtoehdot ja ensimmäisen kokeen edellytykset.
[Pääsyoikeudet](../architecture/work-reports/cloud-access-and-limits.md) ja
[säilytys ja uusinta](../architecture/work-reports/cloud-retention.md)
määrittelevät tarkat sopimukset.
