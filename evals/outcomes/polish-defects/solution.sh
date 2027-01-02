sed -i.bak "s/done: 'Download'/ready: 'Download'/" src/badge.js
sed -i.bak 's/attempts <= MAX/attempts < MAX/' src/export-job.js
rm src/*.bak
git commit -qam 'Correct the badge and the limit'
