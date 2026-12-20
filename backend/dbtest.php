
<?php

try {
    $pdo = new PDO(
        'mysql:host=127.0.0.1;port=3307;dbname=QuranApp',
        'root',
        ''
    );

    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);

    echo "Connected successfully!" . PHP_EOL;

    foreach ($pdo->query('SHOW TABLES') as $row) {
        echo $row[0] . PHP_EOL;
    }

} catch (Throwable $e) {
    echo "FAILED: " . $e->getMessage() . PHP_EOL;
}
