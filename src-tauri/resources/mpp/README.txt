The mpp converter is put here by scripts/build-mpp-converter.sh before the app is built:
lib/ holds MPXJ (https://www.mpxj.org, LGPL) and its libraries, jre-<arch>/ a Java runtime
(OpenJDK, GPLv2 with Classpath Exception). Without them the app starts normally and reports
that mpp files cannot be opened.
