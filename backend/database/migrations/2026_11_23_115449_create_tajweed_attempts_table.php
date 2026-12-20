<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('tajweed_attempts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->unsignedSmallInteger('surah_id');
            $table->string('verse_key', 10);
            $table->unsignedTinyInteger('score');
            $table->json('result');
            $table->timestamps();

            $table->index(['user_id', 'surah_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('tajweed_attempts');
    }
};