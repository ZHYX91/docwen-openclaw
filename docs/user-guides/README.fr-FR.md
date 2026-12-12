# DocWen pour OpenClaw

[English](https://github.com/ZHYX91/docwen-openclaw/blob/main/README.md) · [简体中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-CN.md) · [繁體中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-TW.md) · [Deutsch](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.de-DE.md) · [Français](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.fr-FR.md) · [Español](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.es-ES.md) · [Português](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.pt-BR.md) · [Русский](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ru-RU.md) · [日本語](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ja-JP.md) · [한국어](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ko-KR.md) · [Tiếng Việt](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.vi-VN.md) · [العربية](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ar.md)

Utilisez DocWen depuis OpenClaw pour vérifier des documents, convertir des fichiers et travailler avec des PDF et des feuilles de calcul. Les fichiers restent sur l’ordinateur qui exécute votre Gateway OpenClaw. Le plugin les traite localement avec DocWen installé sur cet ordinateur.

Installez séparément **DocWen 0.24.2 ou ultérieur** avant d’utiliser ce plugin. [Télécharger le plugin](https://github.com/ZHYX91/docwen-openclaw/releases).

**Version d’OpenClaw requise.** Utilisez la version `2026.10.5` de la Gateway et de l’API des plugins.

## Ce que vous pouvez faire

- Vérifier le format d’un fichier et voir les conversions disponibles.
- Rechercher des problèmes dans du Markdown sans modifier l’original.
- Convertir des documents, fusionner ou scinder des PDF, et regrouper des feuilles de calcul ou des images.

## Démarrage rapide

1. **Installer DocWen séparément.** Sur l’ordinateur Windows x64 ou Ubuntu 24.04 x64 qui exécute votre Gateway, installez une [version compatible de DocWen](https://github.com/ZHYX91/docwen/releases) (0.24.2 ou ultérieur). Repérez le chemin absolu complet de `DocWenCLI.exe` sous Windows ou de `DocWenCLI` sous Linux. L’installation de ce plugin **n’installe pas** DocWen.
2. **Installer le plugin OpenClaw.** Téléchargez le fichier `openclaw-docwen-X.Y.Z.tgz` correspondant à la version souhaitée depuis la [page de publication du plugin](https://github.com/ZHYX91/docwen-openclaw/releases), puis installez-le sur l’ordinateur du Gateway :

   ```sh
   openclaw plugins install ./openclaw-docwen-X.Y.Z.tgz
   ```

   Lors d’une installation interactive, OpenClaw vous invite à examiner les capacités du plugin.

3. **Indiquer au plugin le chemin de DocWen.** Renseignez `plugins.entries.docwen.config.binaryPath` avec le chemin absolu de l’exécutable DocWenCLI installé sur l’ordinateur du Gateway.

   La version 4 est en lecture seule par défaut, même après une mise à niveau ou avec le profil `full`. Pour autoriser uniquement la conversion, définissez `plugins.entries.docwen.config.writeTools` sur `["docwen_convert"]`. Les restrictions de la passerelle restent en vigueur.

   Pour utiliser DocWen en lecture seule, ajoutez les noms des outils d’écriture de l’[exemple de configuration](../../openclaw-config.example.json5) à `tools.deny` et conservez les entrées existantes. Si `docwen_info` est indisponible, consultez les [réglages d’accès aux outils (en anglais)](../technical-details.md#tool-access).

   Pour activer un seul outil d’écriture, par exemple `docwen_convert`, retirez son entrée de la liste de refus qui s’applique à l’agent. Si le profil exclut l’outil, élargissez le profil avec `alsoAllow`. Si une liste `allow` explicite s’applique aussi, ajoutez-y également l’outil. Si les deux clés sont nécessaires, placez-les dans des sections distinctes.

4. **Tester la connexion sans modifier de fichiers.** Demandez à OpenClaw d’exécuter `docwen_info` pour vérifier que DocWen est prêt. Utilisez ensuite `docwen_inspect` pour examiner un fichier, `docwen_resources` pour trouver un format ou un modèle, ou `docwen_validate_markdown` pour vérifier du Markdown. Pour convertir un fichier, autorisez l’outil correspondant et choisissez son dossier de sortie.

Les conversions utilisent des chemins absolus sur l’ordinateur du Gateway. Choisissez un nouveau dossier de sortie pour chaque opération. Les dossiers existants et les fichiers d’entrée sont conservés. Si le résultat d’une écriture est incertain, le plugin ne la relance pas automatiquement. Consultez les [exemples](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/examples/basic.fr-FR.md) pour les tâches courantes et la [référence de configuration (en anglais)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#configuration) pour les réglages.

Sous Linux, si le plugin indique que le système de fichiers de sortie n’est pas pris en charge, choisissez un dossier sur un système de fichiers Linux natif. Cela peut se produire avec des disques Windows montés dans WSL.

`docwen_info` sans argument indique l’état de DocWen, les formats de sortie du plugin et un résumé des capacités annoncées par DocWen Core avec leur identifiant, leur opération et leur disponibilité. Pour consulter les entrées et options d’une capacité, transmettez son identifiant exact dans `capabilityId`. Pour effectuer une opération, choisissez un outil enregistré que l’agent OpenClaw actuel est autorisé à utiliser et respectez les paramètres d’entrée de cet outil.

**Images dans Markdown :** Avant Markdown → Word, lancez `docwen_info` avec `{"capabilityId":"convert.markdown_source.to_docx"}` pour vérifier la disponibilité et les options de cette capacité. Fournissez le Markdown comme document `source` et chaque image liée séparément comme `linked_resource`. Son `logicalPath` doit correspondre au chemin écrit dans le Markdown, et tous les fichiers doivent se trouver sur l’ordinateur de la Gateway. Le plugin ne recherche pas d’images dans les dossiers voisins. Ne passez `keepImages`, `ocr` ou `ocrLanguage` que si la capacité choisie propose réellement ces options.

`docwen_validate_markdown` affiche le nombre de résultats par règle. Pour vérifier à nouveau le Markdown et enregistrer un rapport JSON détaillé, exécutez `DocWenCLI validate input.md --report report.json` dans un terminal sur l’ordinateur du Gateway. Cette vérification utilise les réglages locaux de DocWen. Les règles et les options d’exclusion choisies dans OpenClaw s’appliquent uniquement à l’appel précédent. Pour sélectionner la correction des symboles, ajoutez `--check symbol`. Si le terminal ne trouve pas `DocWenCLI`, utilisez le chemin complet de l’exécutable configuré dans `binaryPath`. Dans Windows PowerShell, placez `&` devant le chemin de l’exécutable entre guillemets.

## Fonctionnement

OpenClaw appelle l’exécutable local de DocWen. Vérifier un fichier le laisse intact. Pour convertir ou fusionner des fichiers, choisissez un dossier de sortie. Le plugin vérifie les résultats avant de les enregistrer et ne répète pas automatiquement une écriture dont le résultat est incertain.

Les chemins doivent désigner des fichiers sur **l’ordinateur du Gateway**, et non sur un autre appareil connecté à OpenClaw. Les [détails techniques et de sécurité (en anglais)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md) précisent les règles concernant les fichiers d’entrée, le comportement en cas d’annulation et les états possibles lors de la récupération.

## Outils

| Outil                         | Fonction                                                       | Accès aux fichiers       |
| ----------------------------- | -------------------------------------------------------------- | ------------------------ |
| `docwen_info`                 | Vérifier l’installation de DocWen et les fonctions disponibles | Lecture seule            |
| `docwen_inspect`              | Identifier le format d’un fichier et les actions disponibles   | Lecture seule            |
| `docwen_resources`            | Parcourir les formats, modèles et schémas de numérotation      | Lecture seule            |
| `docwen_validate_markdown`    | Vérifier Markdown et compter les résultats par règle           | Lecture seule            |
| `docwen_convert`              | Convertir des fichiers dans le format choisi                   | Enregistre des résultats |
| `docwen_validate_docx`        | Vérifier un DOCX existant et enregistrer une copie commentée   | Enregistre des résultats |
| `docwen_number_markdown`      | Ajouter ou retirer la numérotation des titres Markdown         | Enregistre des résultats |
| `docwen_merge_pdfs`           | Regrouper des PDF dans l’ordre indiqué                         | Enregistre des résultats |
| `docwen_split_pdf`            | Enregistrer les pages sélectionnées et restantes dans deux PDF | Enregistre des résultats |
| `docwen_merge_tables`         | Regrouper des feuilles de calcul                               | Enregistre des résultats |
| `docwen_merge_images_to_tiff` | Regrouper des images dans un fichier TIFF                      | Enregistre des résultats |

Pour annoter un fichier Word existant, autorisez `docwen_validate_docx` et choisissez un `outputDir` distinct. Le fichier source reste intact ; `output.preferred_artifact` désigne la copie commentée. Pour Markdown → DOCX, l’objet facultatif `docwen_convert.proofread` accepte `enableSymbolPairing`, `enableSymbolCorrection`, `enableTyposRule` et `enableSensitiveWord`. Les règles omises utilisent les valeurs par défaut de DocWen installé. Seul le document Word généré est vérifié. Vérifiez `validate.docx` dans la liste des capacités et consultez les options de la conversion avec `docwen_info` et son paramètre `capabilityId`. Si `validate.docx` ou l’option `proofread` de la conversion choisie manque, mettez DocWen à jour avant de l’utiliser. Ces options ne concernent pas les exports de feuilles de calcul.

Les conversions disponibles dépendent de votre installation de DocWen. Avant de lancer une tâche, le plugin vérifie les fonctions annoncées par DocWen. Pour les champs à renseigner et les protections lors de l’écriture, consultez les [détails techniques (en anglais)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md).

## Développement local

```bash
npm ci
npm run check
npx openclaw plugins validate --root . --entry ./dist/index.js
```

Utilisez `openclaw-config.example.json5` comme modèle de structure pour la configuration. La [documentation sur les tests et la validation des paquets (en anglais)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#testing-and-package-acceptance) décrit la couverture des tests et les vérifications effectuées avec une version de DocWen distribuée sous forme de paquet.

## Versions publiées

Installez une version du plugin depuis la [page GitHub Releases](https://github.com/ZHYX91/docwen-openclaw/releases). Pour compiler, tester, vérifier et publier une version, consultez le [guide de publication destiné aux responsables du projet (en anglais)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/releasing.md). L’installation de ce plugin n’installe ni ne met à jour DocWen.

Pour une vue d’ensemble des fichiers source, consultez les [détails techniques (en anglais)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md).

## Aide et suggestions

Utilisez [GitHub Issues](https://github.com/ZHYX91/docwen-openclaw/issues/new/choose) pour vos questions, signalements de bogues et suggestions. Pour tout sujet sensible ou toute faille présumée, utilisez exclusivement le [formulaire privé](https://github.com/ZHYX91/docwen-openclaw/security/advisories/new). Seuls le propriétaire du dépôt et les collaborateurs invités peuvent soumettre des pull requests.
